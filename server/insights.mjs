import { rowsToRecords } from './sites.mjs';

// Insights are simple rules over the recorded dataset. They describe what the
// data currently says; they do not predict or forecast anything.

function plural(count, singular, pluralForm = `${singular}s`) {
	return count === 1 ? singular : pluralForm;
}

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };

export function computeInsights(values, { state, generatedAt = Date.now() } = {}) {
	const all = rowsToRecords(values).filter((record) => record['STATES']);
	const scopedToState = Boolean(state);
	const scoped = scopedToState
		? all.filter(
				(record) => record['STATES'].toLowerCase() === state.toLowerCase()
			)
		: all;

	const generatedAtIso = new Date(generatedAt).toISOString();
	const states = new Set(scoped.map((record) => record['STATES']));
	const peopleServed = scoped.reduce(
		(sum, record) => sum + (Number(record['PEOPLE SERVED']) || 0),
		0
	);

	const summary = {
		sites: scoped.length,
		states: states.size,
		peopleServed,
	};

	if (!scoped.length) {
		return { insights: [], summary, scope: state || null, generatedAt: generatedAtIso };
	}

	const total = scoped.length;
	const insights = [];

	const highRisk = scoped.filter((r) => r['HEALTH RISK LEVEL'] === 'High');
	if (highRisk.length) {
		insights.push({
			type: 'alert',
			severity: 'high',
			title: 'High Health Risk Sites',
			description: `${highRisk.length} of ${total} ${plural(total, 'site')} ${plural(highRisk.length, 'is', 'are')} rated High health risk.`,
		});
	}

	const turbid = scoped.filter((r) => (parseFloat(r['WATER TURBIDITY']) || 0) > 10);
	if (turbid.length) {
		insights.push({
			type: 'alert',
			severity: 'high',
			title: 'High Turbidity Readings',
			description: `${turbid.length} ${plural(turbid.length, 'site')} ${plural(turbid.length, 'reports', 'report')} high turbidity.`,
		});
	}

	const contaminated = scoped.filter((r) => (parseFloat(r['CONTAMINATION']) || 0) > 0.5);
	if (contaminated.length) {
		insights.push({
			type: 'alert',
			severity: 'medium',
			title: 'Elevated Contamination Index',
			description: `${contaminated.length} ${plural(contaminated.length, 'site')} ${plural(contaminated.length, 'shows', 'show')} an elevated contamination index.`,
		});
	}

	const scarce = scoped.filter((r) => r['SCARCITY'] === 'TRUE');
	if (scarce.length) {
		insights.push({
			type: 'scarcity',
			severity: 'medium',
			title: 'Water Scarcity Flags',
			description: `${scarce.length} ${plural(scarce.length, 'site is', 'sites are')} flagged for water scarcity.`,
		});
	}

	// insights.push({
	// 	type: 'impact',
	// 	severity: 'low',
	// 	title: 'Population Covered',
	// 	description: `${peopleServed.toLocaleString('en-US')} people served across ${total} ${plural(total, 'site')} in ${states.size} ${plural(states.size, 'state')}, as recorded in the dataset.`,
	// });

	insights.sort(
		(a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
	);

	return {
		insights: insights.map((insight) => ({ ...insight, generatedAt: generatedAtIso })),
		summary,
		scope: state || null,
		generatedAt: generatedAtIso,
	};
}
