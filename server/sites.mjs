import { calculateWQI, readingFromRecord } from './kpi.mjs';

export function rowsToRecords(values) {
	if (!values?.length) return [];
	const headers = values[0].map((header) => String(header ?? '').trim());
	return values.slice(1).map((row) => {
		const data = {};
		headers.forEach((header, i) => {
			data[header] = String(row[i] ?? '').trim();
		});
		return data;
	});
}

// Describes which of the site's own readings are of concern. Built only from
// the recorded values; no thresholds are exposed in the text.
function describeConcerns(data) {
	const ph = parseFloat(data['pH LEVEL']);
	const turbidity = parseFloat(data['WATER TURBIDITY']);
	const chlorine = parseFloat(data['CHLORINE LEVEL']);
	const contamination = parseFloat(data['CONTAMINATION']);

	const concerns = [];
	if (!Number.isNaN(ph) && (ph < 6.5 || ph > 8.5)) {
		concerns.push(`pH ${ph}`);
	}
	if (!Number.isNaN(turbidity) && turbidity > 5) {
		concerns.push(`turbidity ${turbidity} NTU`);
	}
	if (!Number.isNaN(chlorine) && (chlorine < 0.2 || chlorine > 0.5)) {
		concerns.push(`chlorine ${chlorine} mg/L`);
	}
	if (!Number.isNaN(contamination) && contamination > 0.3) {
		concerns.push(`contamination index ${contamination}`);
	}
	return concerns;
}

function buildRecommendation(status, data) {
	if (status === 'optimal') return '';

	const concerns = describeConcerns(data);
	if (status === 'critical') {
		return concerns.length
			? `Inspection recommended. Readings of concern: ${concerns.join(', ')}.`
			: 'Inspection recommended. This site is rated High health risk in the latest dataset.';
	}
	return concerns.length
		? `Monitor closely. Readings to watch: ${concerns.join(', ')}.`
		: 'Monitor closely. This site is rated Moderate health risk in the latest dataset.';
}

const isUrl = (value) => /^https?:\/\//i.test(value || '');

// Resolves which spreadsheet (if any) backs each chart for a site. These URLs
// stay on the server: the browser only learns *whether* a chart exists and
// requests the data through /api/series.
function chartSources(data) {
	const pumpType = (data['PUMP TYPE'] || 'Motorized').toLowerCase();
	const isHandPump = pumpType.includes('hand');
	const isMotorized = pumpType.includes('motor');
	const flowUrl = data['FLOW_RATE'] || '';
	const movementUrl = data['MOVEMENT_RATE'] || '';
	const qualityUrl = data['WATER_QUALITY_RATE'] || '';

	return {
		// Hand pumps are tracked by vertical movement rate, everything else by flow rate.
		flow: !isHandPump && isUrl(flowUrl) ? flowUrl : '',
		movement: isHandPump
			? isUrl(movementUrl)
				? movementUrl
				: isUrl(flowUrl)
					? flowUrl
					: ''
			: '',
		quality: isMotorized && isUrl(qualityUrl) ? qualityUrl : '',
	};
}

function siteIdFor(data, index) {
	return `${(data['STATES'] || 'XX').substring(0, 2).toUpperCase()}-${String(
		index + 1
	).padStart(3, '0')}`;
}

function statusFor(data) {
	if (data['HEALTH RISK LEVEL'] === 'High') return 'critical';
	if (data['HEALTH RISK LEVEL'] === 'Moderate') return 'warning';
	return 'optimal';
}

export function computeWaterSites(values) {
	return rowsToRecords(values)
		.map((data, index) => {
			const status = statusFor(data);
			const id = siteIdFor(data, index);
			const sources = chartSources(data);

			return {
				id,
				name: `${data['STATES'] || ''} ${data['WATER INFRASTRUCTURE POINTS'] || 'Site'} ${index + 1}`.trim(),
				type: 'borehole',
				state: data['STATES'] || '',
				coordinates: [
					parseFloat(data['LONGTITUDE']) || 0,
					parseFloat(data['LATITUDE']) || 0,
				],
				quality: {
					ph: parseFloat(data['pH LEVEL']) || 7,
					turbidity: parseFloat(data['WATER TURBIDITY']) || 0,
					chlorine: parseFloat(data['CHLORINE LEVEL']) || 0,
				},
				status,
				peopleServed: Number(data['PEOPLE SERVED']) || 0,
				pumpType: data['PUMP TYPE'] || 'Motorized',
				contamination: parseFloat(data['CONTAMINATION']) || 0,
				healthRisk: data['HEALTH RISK LEVEL'] || 'Low',
				recommendation: buildRecommendation(status, data),
				scarcity: data['SCARCITY'] === 'TRUE',
				principal: data['PRINCIPAL'] || '',
				isMonitored: data['IS MONITORED']?.toUpperCase() === 'TRUE',
				charts: {
					flow: !!sources.flow,
					movement: !!sources.movement,
					quality: !!sources.quality,
				},
			};
		})
		.filter((site) => site.principal?.toUpperCase() !== 'FALSE');
}

/** Looks up the spreadsheet URL behind one chart of one site. Server-side only. */
export function findChartSource(values, siteId, kind) {
	const records = rowsToRecords(values);
	const index = records.findIndex((data, i) => siteIdFor(data, i) === siteId);
	if (index === -1) return null;
	return chartSources(records[index])[kind] || null;
}

/** Sites that report telemetry (IS MONITORED), with their chart sources. */
export function listMonitoredSources(values) {
	return rowsToRecords(values)
		.map((data, index) => ({
			id: siteIdFor(data, index),
			state: data['STATES'] || '',
			sources: chartSources(data),
			monitored: data['IS MONITORED']?.toUpperCase() === 'TRUE',
			principal: data['PRINCIPAL'] || '',
		}))
		.filter((site) => site.monitored && site.principal.toUpperCase() !== 'FALSE');
}

const RISK_ORDER = ['high', 'medium', 'low'];

/** Per-state figures computed from the dataset rows. */
export function computeStateSummaries(values) {
	const byState = new Map();
	for (const data of rowsToRecords(values)) {
		const name = data['STATES'];
		if (!name || data['PRINCIPAL']?.toUpperCase() === 'FALSE') continue;

		const entry = byState.get(name) || {
			name,
			sites: 0,
			peopleServed: 0,
			wqiTotal: 0,
			counts: { high: 0, medium: 0, low: 0 },
		};
		entry.sites += 1;
		entry.peopleServed += Number(data['PEOPLE SERVED']) || 0;
		// Same parsing and scoring as the headline Water Quality Index (kpi.mjs).
		entry.wqiTotal += calculateWQI(readingFromRecord(data));
		const risk = data['HEALTH RISK LEVEL'];
		if (risk === 'High') entry.counts.high += 1;
		else if (risk === 'Moderate') entry.counts.medium += 1;
		else entry.counts.low += 1;
		byState.set(name, entry);
	}

	return [...byState.values()]
		.map(({ counts, wqiTotal, ...state }) => {
			// The most common health-risk rating wins; ties go to the higher risk.
			const riskLevel = RISK_ORDER.reduce((best, level) =>
				counts[level] > counts[best] ? level : best
			);
			// Average Water Quality Index of the state's sites, one decimal like the headline.
			const quality = Math.round((wqiTotal / state.sites) * 10) / 10;
			return { ...state, quality, riskLevel, riskCounts: counts };
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}
