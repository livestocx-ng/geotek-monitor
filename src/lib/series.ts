export type SeriesType = 'flow' | 'movement' | 'quality';

export interface SeriesPoint {
	timestamp: number; // epoch ms in the browser's local time
	value: number;
}

// Chart data is loaded through the server (/api/series); the browser never
// receives or contacts the underlying spreadsheet.
export async function fetchSeries(
	siteId: string,
	type: SeriesType,
): Promise<SeriesPoint[]> {
	const query = new URLSearchParams({ site: siteId, type });
	const response = await fetch(`/api/series?${query}`);
	if (!response.ok) {
		throw new Error(`Series API failed: ${response.status}`);
	}

	const payload = await response.json();
	if (!Array.isArray(payload?.points)) {
		throw new Error('Series API returned an invalid payload');
	}

	const points: SeriesPoint[] = [];
	for (const entry of payload.points) {
		// Zone-less ISO strings are parsed as local wall-clock time.
		const timestamp = new Date(entry?.[0]).getTime();
		const value = Number(entry?.[1]);
		if (Number.isFinite(timestamp) && Number.isFinite(value)) {
			points.push({ timestamp, value });
		}
	}
	return points;
}
