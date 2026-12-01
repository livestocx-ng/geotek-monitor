function rowsToRecords(values) {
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

function stableUnit(seed) {
	let hash = 0;
	for (let i = 0; i < seed.length; i++) {
		hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
	}
	return (hash % 1000) / 1000;
}

function daysAgoIso(seed, maxDays) {
	const days = Math.floor(stableUnit(`${seed}:maint`) * maxDays);
	const date = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
	return date.toISOString().split('T')[0];
}

export function computeWaterSites(values) {
	return rowsToRecords(values)
		.map((data, index) => {
			let status = 'optimal';
			if (data['HEALTH RISK LEVEL'] === 'High') status = 'critical';
			else if (data['HEALTH RISK LEVEL'] === 'Moderate') status = 'warning';

			const id = `${(data['STATES'] || 'XX').substring(0, 2).toUpperCase()}-${String(
				index + 1
			).padStart(3, '0')}`;

			let uptime = 98;
			const unit = stableUnit(`${id}:uptime`);
			if (status === 'critical') uptime = 70 + unit * 20;
			else if (status === 'warning') uptime = 85 + unit * 10;
			else uptime = 95 + unit * 5;

			const pumpType = data['PUMP TYPE'] || 'Motorized';
			const isHandPump = pumpType.toLowerCase().includes('hand');
			const flowRateRaw = data['FLOW_RATE'] || '';
			const movementRaw = data['MOVEMENT_RATE'] || '';
			const waterQualityRaw = data['WATER_QUALITY_RATE'] || '';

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
				uptime: Math.round(uptime * 10) / 10,
				status,
				lastMaintenance: daysAgoIso(id, 90),
				peopleServed: Number(data['PEOPLE SERVED']) || 0,
				pumpType,
				contamination: parseFloat(data['CONTAMINATION']) || 0,
				healthRisk: data['HEALTH RISK LEVEL'] || 'Low',
				scarcity: data['SCARCITY'] === 'TRUE',
				principal: data['PRINCIPAL'] || '',
				isMonitored: data['IS MONITORED']?.toUpperCase() === 'TRUE',
				flowRate: isHandPump ? '' : flowRateRaw,
				movementRate:
					movementRaw && movementRaw.toUpperCase() !== 'NULL'
						? movementRaw
						: isHandPump &&
							  flowRateRaw &&
							  flowRateRaw.toUpperCase() !== 'NULL'
							? flowRateRaw
							: '',
				waterQualityRate:
					waterQualityRaw && waterQualityRaw.toUpperCase() !== 'NULL'
						? waterQualityRaw
						: '',
			};
		})
		.filter((site) => site.principal?.toUpperCase() !== 'FALSE');
}
