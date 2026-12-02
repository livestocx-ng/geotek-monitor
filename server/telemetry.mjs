import { loadSeries } from './series.mjs';
import { listMonitoredSources } from './sites.mjs';

// Uptime and delivery come from the telemetry feeds of monitored sites only
// (IS MONITORED = TRUE). The dataset has no other uptime/volume source, so
// these figures are deliberately scoped to the sites that actually report.
//
// The feeds only log while a pump is operating (scheduled supply windows), so
// they are not continuous. A site counts as "up" on a day when its feed logged
// readings that day; uptime is the share of the last complete days with data.
const WINDOW_DAYS = 7;
const WINDOW_MS = WINDOW_DAYS * 24 * 60 * 60 * 1000;
const MAX_VOLUME_CADENCE_MIN = 60; // slower feeds are totals, not instantaneous rates
const CONCURRENCY = 3;
const DEADLINE_MS = 40_000;
const RESULT_TTL_MS = 15 * 60_000;
const QUOTA_RETRY_DELAY_MS = 8_000;

// Convert one reading of flow_rate into litres per minute.
const FLOW_UNITS_TO_L_PER_MIN = {
	'l/min': 1,
	'l/s': 60,
	'l/h': 1 / 60,
	'm3/h': 1000 / 60,
	'm3/min': 1000,
};

let cached = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function median(sortedNumbers) {
	return sortedNumbers[Math.floor(sortedNumbers.length / 2)];
}

async function loadWithQuotaRetry(args) {
	for (let attempt = 1; ; attempt++) {
		try {
			return await loadSeries(args);
		} catch (error) {
			const quota = /quota|rate limit|429/i.test(String(error?.message));
			if (!quota || attempt >= 3) throw error;
			await sleep(QUOTA_RETRY_DELAY_MS);
		}
	}
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Summarises one feed over the last WINDOW_DAYS complete days (today is
 * excluded because it is still in progress): the share of days with readings,
 * plus delivered volume for flow feeds, counted only for time covered by
 * actual readings.
 */
export function summarizeFeed(points, { kind, nowMs, utcOffsetHours, litersPerUnit }) {
	if (points.length < 2) return null;

	const times = points.map(([iso]) => Date.parse(`${iso}Z`));
	const intervals = [];
	for (let i = 1; i < times.length; i++) {
		const minutes = (times[i] - times[i - 1]) / 60_000;
		if (minutes > 0) intervals.push(minutes);
	}
	if (!intervals.length) return null;
	const cadenceMin = median([...intervals].sort((a, b) => a - b));

	// Sheet timestamps are wall-clock in the deployment's local zone (default WAT).
	const nowWall = nowMs + utcOffsetHours * 3_600_000;
	const todayStart = Math.floor(nowWall / DAY_MS) * DAY_MS;
	const from = todayStart - WINDOW_MS;

	const activeDays = new Set();
	let litersSum = 0;
	for (let i = 0; i < times.length; i++) {
		if (times[i] < from || times[i] >= todayStart) continue;
		activeDays.add(Math.floor(times[i] / DAY_MS));
		litersSum += points[i][1] * litersPerUnit * cadenceMin;
	}

	const measuresVolume = kind === 'flow' && cadenceMin <= MAX_VOLUME_CADENCE_MIN;

	return {
		availability: activeDays.size / WINDOW_DAYS,
		dailyLiters: measuresVolume ? litersSum / WINDOW_DAYS : null,
	};
}

export async function computeTelemetry(values, { serviceAccountKey, env = {} }) {
	if (cached && Date.now() - cached.at < RESULT_TTL_MS) return cached.data;

	const unitKey = String(env.FLOW_RATE_UNIT || 'L/min').toLowerCase();
	const litersPerUnit = FLOW_UNITS_TO_L_PER_MIN[unitKey] ?? 1;
	const utcOffsetHours = Number.isFinite(Number(env.TELEMETRY_UTC_OFFSET_HOURS))
		? Number(env.TELEMETRY_UTC_OFFSET_HOURS)
		: 1;

	const monitored = listMonitoredSources(values);
	const jobs = monitored
		.map((site) => {
			const kind = site.sources.flow ? 'flow' : site.sources.movement ? 'movement' : null;
			return kind ? { ...site, kind, url: site.sources[kind] } : null;
		})
		.filter(Boolean);

	const startedAt = Date.now();
	const nowMs = Date.now();
	const results = [];
	let next = 0;

	const worker = async () => {
		while (next < jobs.length && Date.now() - startedAt < DEADLINE_MS) {
			const job = jobs[next++];
			try {
				const points = await loadWithQuotaRetry({
					serviceAccountKey,
					url: job.url,
					kind: job.kind,
				});
				const summary = summarizeFeed(points, {
					kind: job.kind,
					nowMs,
					utcOffsetHours,
					litersPerUnit,
				});
				if (summary) results.push({ state: job.state, kind: job.kind, ...summary });
			} catch (error) {
				console.error('[telemetry]', job.id, error?.message);
			}
		}
	};
	await Promise.all(Array.from({ length: CONCURRENCY }, worker));

	let data;
	if (!results.length) {
		data = {
			systemUptime: null,
			dailyLiters: null,
			sitesMonitored: monitored.length,
			sitesReporting: 0,
			sitesMeasured: 0,
			windowDays: WINDOW_DAYS,
			byState: {},
			updatedAt: new Date().toISOString(),
		};
	} else {
		const average = (items) =>
			items.reduce((sum, r) => sum + r.availability, 0) / items.length;
		const round1 = (n) => Math.round(n * 1000) / 10;

		const byState = {};
		for (const state of new Set(results.map((r) => r.state))) {
			const items = results.filter((r) => r.state === state);
			byState[state] = {
				uptime: round1(average(items)),
				sitesReporting: items.length,
			};
		}

		const volumes = results.filter((r) => r.dailyLiters !== null);
		data = {
			systemUptime: round1(average(results)),
			dailyLiters: volumes.length
				? Math.round(volumes.reduce((sum, r) => sum + r.dailyLiters, 0))
				: null,
			sitesMonitored: monitored.length,
			sitesReporting: results.length,
			sitesMeasured: volumes.length,
			windowDays: WINDOW_DAYS,
			byState,
			updatedAt: new Date().toISOString(),
		};
	}

	// Only keep results that cover most of the monitored sites; a partial
	// failure (e.g. Google quota) should be retried sooner than 15 minutes.
	if (results.length >= Math.ceil(jobs.length * 0.8)) {
		cached = { at: Date.now(), data };
	}
	return data;
}
