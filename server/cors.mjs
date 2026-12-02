/**
 * CORS without authentication.
 *
 * - Same-origin requests (the dashboard calling its own /api) need no CORS headers.
 * - Cross-origin browsers are only allowed from origins listed in ALLOWED_ORIGINS
 *   (comma-separated, e.g. "https://dashboard.geotekwater.com,http://localhost:8080").
 * - When ALLOWED_ORIGINS is unset, only same-origin use is permitted.
 *
 * Note: CORS only restricts other websites calling the API from a browser.
 * It is not access control; non-browser clients (curl, scripts) can still call it.
 *
 * Returns true when the request was a preflight that has been fully answered.
 */
export function applyCors(req, res, allowedOriginsRaw = '') {
	const allowed = String(allowedOriginsRaw || '')
		.split(',')
		.map((origin) => origin.trim().replace(/\/$/, ''))
		.filter(Boolean);

	const origin = req.headers?.origin;
	const isAllowed = Boolean(origin) && allowed.includes(origin);

	// Responses differ by Origin, so caches must key on it.
	res.setHeader('Vary', 'Origin');

	if (isAllowed) {
		res.setHeader('Access-Control-Allow-Origin', origin);
		res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
		res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
		res.setHeader('Access-Control-Max-Age', '600');
	}

	if (req.method === 'OPTIONS') {
		res.statusCode = isAllowed ? 204 : 403;
		res.end();
		return true;
	}

	return false;
}
