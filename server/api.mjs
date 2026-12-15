import { fetchSheetValues } from './sheets.mjs';
import { computeKpiMetrics } from './kpi.mjs';
import {
	computeWaterSites,
	computeStateSummaries,
	findChartSource,
} from './sites.mjs';
import { computeTelemetry } from './telemetry.mjs';
import { loadSeries, SERIES_KINDS } from './series.mjs';
import { computeInsights } from './insights.mjs';
import { applyCors } from './cors.mjs';

function sendJson(res, status, body) {
	res.statusCode = status;
	res.setHeader('Content-Type', 'application/json; charset=utf-8');
	res.end(JSON.stringify(body));
}

/**
 * Shared handler for /api/kpi, /api/sites, /api/insights, /api/states,
 * /api/telemetry and /api/series.
 * `env` is process.env on Vercel and the loaded .env in the Vite dev server.
 * Works with plain Node request/response objects.
 */
export async function handleApi(name, req, res, env) {
	if (applyCors(req, res, env.ALLOWED_ORIGINS)) return;

	if (req.method !== 'GET' && req.method !== 'HEAD') {
		res.setHeader('Allow', 'GET, HEAD, OPTIONS');
		sendJson(res, 405, { error: 'Method not allowed' });
		return;
	}

	try {
		const { values, fetchedAt } = await fetchSheetValues({
			serviceAccountKey: env.GOOGLE_SERVICE_ACCOUNT_KEY,
			spreadsheetUrl: env.GEOTEK_MONITOR_DATA_SET_URL,
		});
		const updatedAt = new Date(fetchedAt).toISOString();
		const url = new URL(req.url || '/', 'http://localhost');

		res.setHeader(
			'Cache-Control',
			'public, s-maxage=60, stale-while-revalidate=300'
		);

		switch (name) {
			case 'kpi': {
				const metrics = computeKpiMetrics(values);
				if (!metrics) {
					res.setHeader('Cache-Control', 'no-store');
					sendJson(res, 502, { error: 'No site data available' });
					return;
				}
				sendJson(res, 200, { ...metrics, updatedAt });
				return;
			}
			case 'sites':
				// DEFAULT
				sendJson(res, 200, { sites: computeWaterSites(values), updatedAt });

				// MONITORED ONLY
				// sendJson(res, 200, {
				// 	sites: computeWaterSites(values).filter((site) => site.isMonitored),
				// 	updatedAt,
				// });
				return;
			case 'states':
				sendJson(res, 200, { states: computeStateSummaries(values), updatedAt });
				return;
			case 'telemetry': {
				const telemetry = await computeTelemetry(values, {
					serviceAccountKey: env.GOOGLE_SERVICE_ACCOUNT_KEY,
					env,
				});
				res.setHeader(
					'Cache-Control',
					'public, s-maxage=900, stale-while-revalidate=1800'
				);
				sendJson(res, 200, telemetry);
				return;
			}
			case 'series': {
				const kind = url.searchParams.get('type') || '';
				const siteId = url.searchParams.get('site') || '';
				if (!Object.hasOwn(SERIES_KINDS, kind) || !siteId) {
					res.setHeader('Cache-Control', 'no-store');
					sendJson(res, 400, { error: 'Invalid request' });
					return;
				}
				// The spreadsheet behind a chart is resolved on the server from the
				// site id; the browser never sees or supplies a URL.
				const source = findChartSource(values, siteId, kind);
				if (!source) {
					res.setHeader('Cache-Control', 'no-store');
					sendJson(res, 404, { error: 'No chart data for this site' });
					return;
				}
				const points = await loadSeries({
					serviceAccountKey: env.GOOGLE_SERVICE_ACCOUNT_KEY,
					url: source,
					kind,
				});
				res.setHeader(
					'Cache-Control',
					'public, s-maxage=300, stale-while-revalidate=900'
				);
				sendJson(res, 200, { points });
				return;
			}
			case 'insights':
				sendJson(
					res,
					200,
					computeInsights(values, {
						state: url.searchParams.get('state') || undefined,
						generatedAt: fetchedAt,
					})
				);
				return;
			default:
				sendJson(res, 404, { error: 'Not found' });
		}
	} catch (error) {
		console.error(`[api/${name}]`, error);
		res.setHeader('Cache-Control', 'no-store');
		// Don't leak internal error details to the client.
		sendJson(res, 502, { error: 'Failed to load data' });
	}
}
