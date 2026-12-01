import { createSign } from 'node:crypto';
import dns from 'node:dns';

// Prefer IPv4 — IPv6 routes to Google often time out on some networks.
dns.setDefaultResultOrder('ipv4first');

const CACHE_TTL_MS = 60_000;
const MAX_RETRIES = 3;
const sheetCache = new Map();

export function parseSheetUrl(url = '') {
	const id = url.match(/\/d\/([a-zA-Z0-9-_]+)/)?.[1] ?? '';
	const gid = url.match(/[?#&]gid=(\d+)/)?.[1] ?? '0';
	return { id, gid: Number(gid) };
}

function b64url(value) {
	return Buffer.from(typeof value === 'string' ? value : JSON.stringify(value))
		.toString('base64')
		.replace(/=/g, '')
		.replace(/\+/g, '-')
		.replace(/\//g, '_');
}

function parseServiceAccount(raw) {
	if (!raw) {
		throw new Error('GOOGLE_SERVICE_ACCOUNT_KEY is not set');
	}
	if (typeof raw === 'object') return raw;
	return JSON.parse(raw);
}

async function fetchWithRetry(url, options = {}, retries = MAX_RETRIES) {
	let lastError;
	for (let attempt = 1; attempt <= retries; attempt++) {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 20_000);
		try {
			const response = await fetch(url, {
				...options,
				signal: controller.signal,
			});
			clearTimeout(timeout);
			return response;
		} catch (error) {
			clearTimeout(timeout);
			lastError = error;
			if (attempt < retries) {
				await new Promise((resolve) => setTimeout(resolve, attempt * 500));
			}
		}
	}
	throw lastError;
}

async function getAccessToken(serviceAccount) {
	const now = Math.floor(Date.now() / 1000);
	const header = b64url({ alg: 'RS256', typ: 'JWT' });
	const claim = b64url({
		iss: serviceAccount.client_email,
		scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
		aud: serviceAccount.token_uri,
		iat: now,
		exp: now + 3600,
	});
	const unsigned = `${header}.${claim}`;
	const signer = createSign('RSA-SHA256');
	signer.update(unsigned);
	signer.end();
	const signature = signer
		.sign(serviceAccount.private_key, 'base64')
		.replace(/=/g, '')
		.replace(/\+/g, '-')
		.replace(/\//g, '_');

	const tokenRes = await fetchWithRetry(serviceAccount.token_uri, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
			assertion: `${unsigned}.${signature}`,
		}),
	});
	const tokenJson = await tokenRes.json();
	if (!tokenJson.access_token) {
		throw new Error(
			`Failed to obtain Google access token: ${JSON.stringify(tokenJson)}`
		);
	}
	return tokenJson.access_token;
}

async function fetchSheetValuesUncached({
	serviceAccountKey,
	spreadsheetUrl,
}) {
	const serviceAccount = parseServiceAccount(serviceAccountKey);
	const { id: spreadsheetId, gid } = parseSheetUrl(spreadsheetUrl);

	if (!spreadsheetId) {
		throw new Error('Invalid GEOTEK_MONITOR_DATA_SET_URL');
	}

	const accessToken = await getAccessToken(serviceAccount);
	const authHeaders = { Authorization: `Bearer ${accessToken}` };

	const metaRes = await fetchWithRetry(
		`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties`,
		{ headers: authHeaders }
	);
	const meta = await metaRes.json();
	if (meta.error) {
		throw new Error(meta.error.message || 'Failed to load spreadsheet metadata');
	}

	const target =
		(meta.sheets || []).find((sheet) => sheet.properties?.sheetId === gid) ||
		meta.sheets?.[0];
	const sheetTitle = target?.properties?.title;
	if (!sheetTitle) {
		throw new Error('No sheet tab found for the configured gid');
	}

	const valuesRes = await fetchWithRetry(
		`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
			`'${sheetTitle}'`
		)}`,
		{ headers: authHeaders }
	);
	const valuesJson = await valuesRes.json();
	if (valuesJson.error) {
		throw new Error(valuesJson.error.message || 'Failed to load sheet values');
	}

	return {
		title: sheetTitle,
		values: valuesJson.values || [],
	};
}

export async function fetchSheetValues({
	serviceAccountKey,
	spreadsheetUrl,
}) {
	const cacheKey = String(spreadsheetUrl || '');
	const cached = sheetCache.get(cacheKey);
	if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
		return cached.data;
	}

	const data = await fetchSheetValuesUncached({
		serviceAccountKey,
		spreadsheetUrl,
	});
	sheetCache.set(cacheKey, { at: Date.now(), data });
	return data;
}

export function valuesToCsv(values) {
	return (values || [])
		.map((row) =>
			row
				.map((cell) => {
					const text = String(cell ?? '');
					if (/[",\n\r]/.test(text)) {
						return `"${text.replace(/"/g, '""')}"`;
					}
					return text;
				})
				.join(',')
		)
		.join('\n');
}
