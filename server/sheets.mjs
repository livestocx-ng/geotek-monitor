import { createSign } from 'node:crypto';
import dns from 'node:dns';
import * as XLSX from 'xlsx';

// Prefer IPv4 — IPv6 routes to Google often time out on some networks.
dns.setDefaultResultOrder('ipv4first');

const CACHE_TTL_MS = 60_000;
const MAX_RETRIES = 3;
const MAX_CACHE_ENTRIES = 40;
const sheetCache = new Map();
const tokenCache = new Map();
// Drive read access is only used to download Office-format spreadsheets (.xlsx
// stored in Drive), which the Sheets API cannot read. The service account can
// only ever see files that are shared with it or shared publicly.
const SCOPES = [
	'https://www.googleapis.com/auth/spreadsheets.readonly',
	'https://www.googleapis.com/auth/drive.readonly',
].join(' ');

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
	const cached = tokenCache.get(serviceAccount.client_email);
	if (cached && cached.expiresAt - Date.now() > 60_000) {
		return cached.token;
	}

	const now = Math.floor(Date.now() / 1000);
	const header = b64url({ alg: 'RS256', typ: 'JWT' });
	const claim = b64url({
		iss: serviceAccount.client_email,
		scope: SCOPES,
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
	tokenCache.set(serviceAccount.client_email, {
		token: tokenJson.access_token,
		expiresAt: Date.now() + (tokenJson.expires_in || 3600) * 1000,
	});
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

	const hasGid = /[?#&]gid=\d+/.test(spreadsheetUrl || '');
	let sheetTitle = '';
	let range = 'A:ZZ'; // no sheet name = first tab, saving a metadata request

	// Only look up tab names when the URL points at a specific tab; this keeps
	// us well inside the Sheets API per-minute read quota.
	if (hasGid) {
		const metaRes = await fetchWithRetry(
			`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties`,
			{ headers: authHeaders }
		);
		const meta = await metaRes.json();
		if (meta.error) {
			throw new Error(
				meta.error.message || 'Failed to load spreadsheet metadata'
			);
		}

		const target =
			(meta.sheets || []).find((sheet) => sheet.properties?.sheetId === gid) ||
			meta.sheets?.[0];
		sheetTitle = target?.properties?.title;
		if (!sheetTitle) {
			throw new Error('No sheet tab found for the configured gid');
		}
		range = `'${sheetTitle}'`;
	}

	const valuesRes = await fetchWithRetry(
		`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
			range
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
		fetchedAt: Date.now(),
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
	// Keep memory bounded: the cache also holds large per-site time series.
	while (sheetCache.size > MAX_CACHE_ENTRIES) {
		sheetCache.delete(sheetCache.keys().next().value);
	}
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

const OFFICE_FILE_ERROR = /not supported for this document|Office file/i;
// Drive ids already known to be Office files, so repeat reads skip the Sheets API.
const officeFileIds = new Set();

function parseCsv(text) {
	const rows = [];
	let row = [];
	let field = '';
	let quoted = false;

	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (quoted) {
			if (char === '"' && text[i + 1] === '"') {
				field += '"';
				i++;
			} else if (char === '"') {
				quoted = false;
			} else {
				field += char;
			}
		} else if (char === '"') {
			quoted = true;
		} else if (char === ',') {
			row.push(field);
			field = '';
		} else if (char === '\n' || char === '\r') {
			if (char === '\r' && text[i + 1] === '\n') i++;
			row.push(field);
			field = '';
			rows.push(row);
			row = [];
		} else {
			field += char;
		}
	}
	if (field !== '' || row.length) {
		row.push(field);
		rows.push(row);
	}
	return rows;
}

async function driveRequest(serviceAccountKey, path) {
	const accessToken = await getAccessToken(parseServiceAccount(serviceAccountKey));
	return fetchWithRetry(`https://www.googleapis.com/drive/v3/files/${path}`, {
		headers: { Authorization: `Bearer ${accessToken}` },
	});
}

// Native Google Sheets (first tab) via Drive export. Drive has a far larger
// read quota than the Sheets API, which matters when many feeds are read at once.
async function fetchDriveCsvValues({ serviceAccountKey, spreadsheetUrl }) {
	const { id } = parseSheetUrl(spreadsheetUrl);
	const response = await driveRequest(
		serviceAccountKey,
		`${id}/export?mimeType=text%2Fcsv&supportsAllDrives=true`
	);
	if (!response.ok) {
		throw new Error(`Drive export failed (HTTP ${response.status})`);
	}
	return parseCsv(await response.text());
}

async function fetchOfficeFileValues({ serviceAccountKey, spreadsheetUrl }) {
	const { id } = parseSheetUrl(spreadsheetUrl);
	const response = await driveRequest(
		serviceAccountKey,
		`${id}?alt=media&supportsAllDrives=true`
	);
	if (!response.ok) {
		throw new Error(`Drive download failed (HTTP ${response.status})`);
	}

	const workbook = XLSX.read(Buffer.from(await response.arrayBuffer()), {
		type: 'buffer',
	});
	const worksheet = workbook.Sheets[workbook.SheetNames[0]];
	// raw: true keeps dates as Excel serial numbers so time-of-day is not lost.
	return XLSX.utils.sheet_to_json(worksheet, {
		header: 1,
		raw: true,
		defval: '',
	});
}

/**
 * Reads any spreadsheet the service account can reach and returns its rows as
 * an array of arrays:
 *  - Office-format files stored in Drive: Drive download (+ SheetJS).
 *  - Native sheets without a tab id: Drive CSV export (first tab, one request).
 *  - Native sheets with a tab id: Sheets API (resolves the tab by gid).
 */
export async function fetchTableValues({ serviceAccountKey, spreadsheetUrl }) {
	const { id } = parseSheetUrl(spreadsheetUrl);
	const hasGid = /[?#&]gid=\d+/.test(spreadsheetUrl || '');
	const args = { serviceAccountKey, spreadsheetUrl };

	if (officeFileIds.has(id)) return fetchOfficeFileValues(args);

	if (!hasGid) {
		try {
			return await fetchDriveCsvValues(args);
		} catch {
			// Not exportable as a native sheet; fall through to the other readers.
		}
	}

	try {
		const { values } = await fetchSheetValues(args);
		return values;
	} catch (error) {
		if (!OFFICE_FILE_ERROR.test(String(error?.message))) throw error;
		officeFileIds.add(id);
		return fetchOfficeFileValues(args);
	}
}
