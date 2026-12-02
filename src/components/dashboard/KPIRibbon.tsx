import { useEffect, useState } from 'react';
import { Droplet, Users, Activity, AlertCircle, TrendingUp } from 'lucide-react';
import { Card } from '@/components/ui/card';

interface KpiMetrics {
	waterQualityIndex: number;
	peopleServed: number;
	criticalSites: number;
	warningSites: number;
}

// Uptime and delivery come from the telemetry of monitored sites only.
// null means the feeds could not be read, never a made-up number.
interface TelemetryMetrics {
	systemUptime: number | null;
	dailyLiters: number | null;
	sitesMonitored: number;
	sitesReporting: number;
	sitesMeasured: number;
	windowDays: number;
}

const REFRESH_MS = 5 * 60 * 1000;

const METRIC_KEYS: (keyof KpiMetrics)[] = [
	'waterQualityIndex',
	'peopleServed',
	'criticalSites',
	'warningSites',
];

// Values come straight from /api/kpi. There are no client-side defaults or
// simulated drift: if the API fails, the ribbon says so instead of inventing numbers.
const fetchKpiMetrics = async (): Promise<KpiMetrics> => {
	const response = await fetch('/api/kpi');
	if (!response.ok) {
		throw new Error(`KPI API failed: ${response.status}`);
	}

	const payload = await response.json();
	const metrics = {} as KpiMetrics;
	for (const key of METRIC_KEYS) {
		const value = Number(payload?.[key]);
		if (!Number.isFinite(value)) {
			throw new Error(`KPI API returned an invalid value for "${key}"`);
		}
		metrics[key] = value;
	}
	return metrics;
};

const fetchTelemetry = async (): Promise<TelemetryMetrics> => {
	const response = await fetch('/api/telemetry');
	if (!response.ok) {
		throw new Error(`Telemetry API failed: ${response.status}`);
	}

	const payload = await response.json();
	const nullableNumber = (value: unknown) =>
		value === null || value === undefined || !Number.isFinite(Number(value))
			? null
			: Number(value);

	return {
		systemUptime: nullableNumber(payload?.systemUptime),
		dailyLiters: nullableNumber(payload?.dailyLiters),
		sitesMonitored: Number(payload?.sitesMonitored) || 0,
		sitesReporting: Number(payload?.sitesReporting) || 0,
		sitesMeasured: Number(payload?.sitesMeasured) || 0,
		windowDays: Number(payload?.windowDays) || 7,
	};
};

interface MetricCardProps {
	icon: React.ReactNode;
	label: string;
	value: string | number;
	disableAnimation?: boolean;
	hint?: string;
}

const MetricCard = ({ icon, label, value, disableAnimation, hint }: MetricCardProps) => {
	const [displayValue, setDisplayValue] = useState(0);
	const targetValue = typeof value === 'number' ? value : parseFloat(value);

	useEffect(() => {
		if (isNaN(targetValue) || disableAnimation) {
			setDisplayValue(targetValue);
			return;
		}

		let start = 0;
		const duration = 1500;
		const increment = targetValue / (duration / 16);

		const timer = setInterval(() => {
			start += increment;
			if (start >= targetValue) {
				setDisplayValue(targetValue);
				clearInterval(timer);
			} else {
				setDisplayValue(Math.floor(start));
			}
		}, 16);

		return () => clearInterval(timer);
	}, [targetValue, disableAnimation]);

	const formatValue = () => {
		if (disableAnimation) return value;
		if (typeof value === 'string' && value.includes('/')) {
			return value;
		}
		return displayValue.toLocaleString();
	};

	return (
		<Card className='flex-1 p-4 bg-dashboard-panel hover:bg-dashboard-elevated transition-all group cursor-default'>
			<div className='flex items-start justify-between'>
				<div className='flex items-center gap-3'>
					<div className='w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary group-hover:bg-primary/20 transition-colors'>
						{icon}
					</div>
					<div>
						<div className='text-xs text-muted-foreground mb-1'>
							{label}
						</div>
						<div className='text-1xl font-bold animate-counter-up'>
							{formatValue()}
						</div>
						{hint && (
							<div className='text-[10px] text-muted-foreground mt-0.5'>
								{hint}
							</div>
						)}
					</div>
				</div>
			</div>
		</Card>
	);
};

const KPIRibbon = () => {
	const [metrics, setMetrics] = useState<KpiMetrics | null>(null);
	const [error, setError] = useState(false);
	const [telemetry, setTelemetry] = useState<TelemetryMetrics | null>(null);
	const [telemetryError, setTelemetryError] = useState(false);

	useEffect(() => {
		let cancelled = false;

		const loadMetrics = async () => {
			try {
				const next = await fetchKpiMetrics();
				if (!cancelled) {
					setMetrics(next);
					setError(false);
				}
			} catch (err) {
				console.error('Error loading KPI metrics:', err);
				if (!cancelled) setError(true);
			}
		};

		// Telemetry is slower (it reads live feeds), so it loads independently
		// and never blocks the other cards.
		const loadTelemetry = async () => {
			try {
				const next = await fetchTelemetry();
				if (!cancelled) {
					setTelemetry(next);
					setTelemetryError(false);
				}
			} catch (err) {
				console.error('Error loading telemetry metrics:', err);
				if (!cancelled) setTelemetryError(true);
			}
		};

		loadMetrics();
		loadTelemetry();
		const interval = setInterval(() => {
			loadMetrics();
			loadTelemetry();
		}, REFRESH_MS);

		return () => {
			cancelled = true;
			clearInterval(interval);
		};
	}, []);

	if (!metrics) {
		return (
			<footer className='fixed bottom-0 left-0 w-full h-28 bg-dashboard-panel border-t border-border px-6 py-3 z-50'>
				<div className='flex gap-3 h-full overflow-x-auto items-center justify-center'>
					<div className='text-muted-foreground'>
						{error ? 'Metrics are currently unavailable.' : 'Loading metrics...'}
					</div>
				</div>
			</footer>
		);
	}

	const telemetryPending = !telemetry && !telemetryError;
	const unavailable = telemetryPending ? 'Loading...' : 'Unavailable';
	const days = telemetry?.windowDays ?? 7;

	const uptimeValue =
		telemetry?.systemUptime != null
			? `${telemetry.systemUptime}%`
			: unavailable;
	const uptimeHint =
		telemetry?.systemUptime != null
			? `${telemetry.sitesReporting} of ${telemetry.sitesMonitored} monitored sites · active days, last ${days}`
			: undefined;

	const deliveryValue =
		telemetry?.dailyLiters != null
			? `${telemetry.dailyLiters.toLocaleString()} L`
			: unavailable;
	const deliveryHint =
		telemetry?.dailyLiters != null
			? `${telemetry.sitesMeasured} flow-metered sites · daily avg, last ${days} days`
			: undefined;

	return (
		<footer className='fixed bottom-0 left-0 w-full h28 bg-dashboard-panel border-t border-border px-6 py-2 z-50'>
			<div className='flex gap-3 h-full overflow-x-auto'>
				<MetricCard
					icon={<Droplet className='w-5 h-5' />}
					label='Water Quality Index'
					value={`${metrics.waterQualityIndex}/100`}
				/>
				<MetricCard
					icon={<Users className='w-5 h-5' />}
					label='People Served'
					value={metrics.peopleServed}
				/>
				<MetricCard
					icon={<Activity className='w-5 h-5' />}
					label='System Uptime'
					value={uptimeValue}
					hint={uptimeHint}
					disableAnimation
				/>
				<MetricCard
					icon={<AlertCircle className='w-5 h-5' />}
					label='At-Risk Sites'
					value={metrics.criticalSites}
				/>
				<MetricCard
					icon={<TrendingUp className='w-5 h-5' />}
					label='Daily Water Delivery'
					value={deliveryValue}
					hint={deliveryHint}
					disableAnimation
				/>
			</div>
		</footer>
	);
};

export default KPIRibbon;
