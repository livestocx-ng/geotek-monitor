const DEFAULT_METRICS = {
	waterQualityIndex: 89.0,
	peopleServed: 142000,
	systemUptime: 96.2,
	criticalSites: 8,
	warningSites: 22,
	dailyLiters: 612000,
};

function rowsToSiteData(values) {
	if (!values?.length) return [];

	const headers = values[0].map((header) => String(header ?? '').trim());

	return values
		.slice(1)
		.map((cols) => {
			const row = {};
			headers.forEach((header, i) => {
				row[header] = String(cols[i] ?? '').trim();
			});

			return {
				state: row['STATES'] || '',
				turbidity: parseFloat(row['WATER TURBIDITY']) || 0,
				ph: parseFloat(row['pH LEVEL']) || 0,
				chlorine: parseFloat(row['CHLORINE LEVEL']) || 0,
				contamination: parseFloat(row['CONTAMINATION']) || 0,
				healthRisk: row['HEALTH RISK LEVEL'] || '',
				scarcity: row['SCARCITY'] === 'TRUE',
				pumpType: row['PUMP TYPE'] || '',
				peopleServed: parseFloat(row['PEOPLE SERVED']) || 0,
			};
		})
		.filter((item) => item.state && !Number.isNaN(item.turbidity));
}

function calculateWQI(item) {
	let score = 100;

	// pH scoring (optimal: 6.5-8.5)
	if (item.ph < 6.0 || item.ph > 9.0) score -= 30;
	else if (item.ph < 6.5 || item.ph > 8.5) score -= 15;

	// Turbidity scoring (optimal: <5 NTU)
	if (item.turbidity > 10) score -= 25;
	else if (item.turbidity > 5) score -= 10;

	// Chlorine scoring (optimal: 0.2-0.5 mg/L)
	if (item.chlorine < 0.1 || item.chlorine > 1.0) score -= 20;
	else if (item.chlorine < 0.2 || item.chlorine > 0.5) score -= 10;

	// Contamination impact
	if (item.contamination > 0.5) score -= 25;
	else if (item.contamination > 0.3) score -= 15;

	return Math.max(0, Math.min(100, score));
}

export function computeKpiMetrics(values) {
	const processedData = rowsToSiteData(values);
	if (!processedData.length) {
		return { ...DEFAULT_METRICS };
	}

	const wqiScores = processedData.map(calculateWQI);
	const avgWQI =
		wqiScores.reduce((sum, score) => sum + score, 0) / wqiScores.length;

	const totalPeopleServed = processedData.reduce(
		(sum, item) => sum + item.peopleServed,
		0
	);

	const totalSites = processedData.length;
	const optimalSites = processedData.filter((d) => d.healthRisk === 'Low')
		.length;
	const uptime = (optimalSites / totalSites) * 100;

	const criticalSites = processedData.filter(
		(d) => d.healthRisk === 'High'
	).length;
	const warningSites = processedData.filter(
		(d) => d.healthRisk === 'Moderate'
	).length;

	const avgLitersPerPersonPerDay = 20;
	const dailyLiters = totalPeopleServed * avgLitersPerPersonPerDay;

	return {
		waterQualityIndex: Math.round(avgWQI * 10) / 10,
		peopleServed: totalPeopleServed,
		systemUptime: Math.round(uptime * 10) / 10,
		criticalSites,
		warningSites,
		dailyLiters,
	};
}

export { DEFAULT_METRICS };
