import * as XLSX from 'xlsx';
import { fetchTableValues } from './sheets.mjs';

const SERIES_TTL_MS = 5 * 60_000;
const MAX_SERIES_CACHE = 40;
const seriesCache = new Map();

export const SERIES_KINDS = {
	flow: { ts: /date|time|day|timestamp/i, value: /flow|rate|discharge|volume/i, decimals: 1 },
	movement: { ts: /date|time|timestamp/i, value: /movement|rate|value/i, decimals: 2 },
	quality: { ts: /date|time|timestamp|datetime/i, value: /water_quality|tds|ppm/i, decimals: 2 },
};

const pad = (n) => String(n).padStart(2, '0');

// Wall-clock timestamps are kept exactly as recorded in the sheet and sent as
// zone-less ISO strings, so the browser reads them as local time (as before).
function formatWallClock(y, mo, d, h = 0, mi = 0, s = 0) {
	return `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}:${pad(s)}`;
}

function applyTime(timePart, meridiem) {
	const [hh, mm, ss] = timePart.split(':').map(Number);
	let hours = hh;
	if (meridiem) {
		const isPm = /p/i.test(meridiem);
		if (isPm && hours < 12) hours += 12;
		if (!isPm && hours === 12) hours = 0;
	}
	return [hours, mm || 0, ss || 0];
}

// Accepts "2026-02-01 6:30", "1/5/2025 2:30 PM", "1/5/25", or an Excel serial.
export function parseTimestamp(raw) {
	if (typeof raw === 'number') {
		const dc = XLSX.SSF.parse_date_code(raw);
		if (!dc) return null;
		return formatWallClock(dc.y, dc.m, dc.d, dc.H || 0, dc.M || 0, Math.round(dc.S || 0));
	}

	const s = String(raw ?? '').trim();
	if (!s) return null;

	const dtMatch = s.match(/^(.*?)[ T](\d{1,2}:\d{2}(?::\d{2})?)\s*([AaPp][Mm])?$/);
	const datePart = dtMatch ? dtMatch[1].trim() : s;
	const [h, mi, sec] = dtMatch ? applyTime(dtMatch[2], dtMatch[3]) : [0, 0, 0];

	let m;
	if ((m = datePart.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) {
		return formatWallClock(+m[1], +m[2], +m[3], h, mi, sec);
	}
	if ((m = datePart.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/))) {
		const year = +m[3] < 100 ? 2000 + +m[3] : +m[3];
		return formatWallClock(year, +m[1], +m[2], h, mi, sec);
	}

	const native = new Date(s);
	if (Number.isNaN(native.getTime())) return null;
	return formatWallClock(
		native.getFullYear(),
		native.getMonth() + 1,
		native.getDate(),
		native.getHours(),
		native.getMinutes(),
		native.getSeconds()
	);
}

export function parseSeries(values, kind) {
	const config = SERIES_KINDS[kind];
	if (!config || !values?.length) return [];

	const headers = values[0].map((h) => String(h ?? '').trim());
	const tsIdx = headers.findIndex((h) => config.ts.test(h));
	const valueIdx = headers.findIndex((h) => config.value.test(h));
	if (tsIdx === -1 || valueIdx === -1) return [];

	const factor = 10 ** config.decimals;
	const points = [];
	for (const row of values.slice(1)) {
		const t = parseTimestamp(row[tsIdx]);
		const v = parseFloat(String(row[valueIdx] ?? ''));
		if (t === null || Number.isNaN(v) || v < 0) continue;
		points.push([t, Math.round(v * factor) / factor]);
	}
	// Zero-padded ISO strings sort chronologically.
	return points.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

export async function loadSeries({ serviceAccountKey, url, kind }) {
	const key = `${kind}|${url}`;
	const cached = seriesCache.get(key);
	if (cached && Date.now() - cached.at < SERIES_TTL_MS) return cached.points;

	const values = await fetchTableValues({
		serviceAccountKey,
		spreadsheetUrl: url,
	});
	const points = parseSeries(values, kind);

	seriesCache.set(key, { at: Date.now(), points });
	while (seriesCache.size > MAX_SERIES_CACHE) {
		seriesCache.delete(seriesCache.keys().next().value);
	}
	return points;
}
