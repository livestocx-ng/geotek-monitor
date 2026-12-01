import { fetchSheetValues } from '../server/sheets.mjs';
import { computeKpiMetrics, DEFAULT_METRICS } from '../server/kpi.mjs';

export default async function handler(req, res) {
	res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
	res.setHeader('Access-Control-Allow-Origin', '*');

	if (req.method === 'OPTIONS') {
		res.status(204).end();
		return;
	}

	try {
		const { values } = await fetchSheetValues({
			serviceAccountKey: process.env.GOOGLE_SERVICE_ACCOUNT_KEY,
			spreadsheetUrl: process.env.GEOTEK_MONITOR_DATA_SET_URL,
		});

		const metrics = computeKpiMetrics(values);
		res.setHeader('Content-Type', 'application/json; charset=utf-8');
		res.status(200).json(metrics);
	} catch (error) {
		console.error('[api/kpi]', error);
		res.status(200).json(DEFAULT_METRICS);
	}
}
