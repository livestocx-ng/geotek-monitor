import { fetchSheetValues } from '../server/sheets.mjs';
import { computeWaterSites } from '../server/sites.mjs';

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

		const sites = computeWaterSites(values);
		res.setHeader('Content-Type', 'application/json; charset=utf-8');
		res.status(200).json({ sites });
	} catch (error) {
		console.error('[api/sites]', error);
		res.status(500).json({
			error: error instanceof Error ? error.message : 'Failed to load sites',
			sites: [],
		});
	}
}
