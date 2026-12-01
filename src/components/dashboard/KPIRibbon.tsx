import { useEffect, useState } from 'react';
import { Droplet, Users, Activity, AlertCircle, TrendingUp } from 'lucide-react';
import { Card } from '@/components/ui/card';

interface KpiMetrics {
	waterQualityIndex: number;
	peopleServed: number;
	systemUptime: number;
	criticalSites: number;
	warningSites: number;
	dailyLiters: number;
}

const DEFAULT_METRICS: KpiMetrics = {
	waterQualityIndex: 89.0,
	peopleServed: 142000,
	systemUptime: 96.2,
	criticalSites: 8,
	warningSites: 22,
	dailyLiters: 612000,
};

const fetchKpiMetrics = async (): Promise<KpiMetrics> => {
	try {
		const response = await fetch('/api/kpi');
		if (!response.ok) {
			throw new Error(`KPI API failed: ${response.status}`);
		}
		const metrics = await response.json();
		return {
			waterQualityIndex: Number(metrics.waterQualityIndex) || DEFAULT_METRICS.waterQualityIndex,
			peopleServed: Number(metrics.peopleServed) || DEFAULT_METRICS.peopleServed,
			systemUptime: Number(metrics.systemUptime) || DEFAULT_METRICS.systemUptime,
			criticalSites: Number(metrics.criticalSites) || DEFAULT_METRICS.criticalSites,
			warningSites: Number(metrics.warningSites) || DEFAULT_METRICS.warningSites,
			dailyLiters: Number(metrics.dailyLiters) || DEFAULT_METRICS.dailyLiters,
		};
	} catch (error) {
		console.error('Error loading KPI metrics:', error);
		return { ...DEFAULT_METRICS };
	}
};

interface MetricCardProps {
	icon: React.ReactNode;
	label: string;
	value: string | number;
	change?: string;
	trend?: 'up' | 'down' | 'neutral';
	disableAnimation?: boolean;
}

const MetricCard = ({ icon, label, value, change, trend, disableAnimation }: MetricCardProps) => {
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

	const getTrendColor = () => {
		switch (trend) {
			case 'up':
				return 'text-metric-success';
			case 'down':
				return 'text-metric-danger';
			default:
				return 'text-muted-foreground';
		}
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
					</div>
				</div>
				{change && (
					<div className={`text-xs font-medium ${getTrendColor()}`}>
						{change}
					</div>
				)}
			</div>
		</Card>
	);
};

const KPIRibbon = () => {
	const [metrics, setMetrics] = useState<KpiMetrics>({ ...DEFAULT_METRICS });
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		const loadMetrics = async () => {
			setLoading(true);
			const calculatedMetrics = await fetchKpiMetrics();
			setMetrics({ ...calculatedMetrics, systemUptime: 87 });
			setLoading(false);
		};

		loadMetrics();
	}, []);


	// Water Quality Index
	useEffect(() => {
		if (loading) return;

		const eightHours = 8 * 60 * 60 * 1000;
		const STORAGE_KEY = 'geotek_wqi_v1';
		const getLatestScheduledTimestamp = (nowMs: number) => {
			const now = new Date(nowMs);
			const anchor = new Date(now);
			anchor.setHours(6, 30, 0, 0); // Daily anchor: 6:30 AM

			if (nowMs < anchor.getTime()) {
				anchor.setDate(anchor.getDate() - 1);
			}

			const diff = nowMs - anchor.getTime();
			const intervalsSinceAnchor = Math.floor(diff / eightHours);
			return anchor.getTime() + intervalsSinceAnchor * eightHours;
		};

		let state = {
			lastUpdated: getLatestScheduledTimestamp(Date.now()),
			value: metrics.waterQualityIndex
		};
		const stored = localStorage.getItem(STORAGE_KEY);

		if (stored) {
			try {
				state = JSON.parse(stored);
			} catch (e) {
				console.log(e);
			}
		} else {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
		}

		const updateValue = () => {
			const now = Date.now();
			const latestScheduled = getLatestScheduledTimestamp(now);
			const intervalsPassed = Math.floor((latestScheduled - state.lastUpdated) / eightHours);

			if (intervalsPassed > 0) {
				let newValue = state.value;
				for (let i = 0; i < intervalsPassed; i++) {
					const change = Math.floor(Math.random() * 7) - 3;
					newValue = Math.max(70, Math.min(93, newValue + change));
				}

				state = {
					lastUpdated: state.lastUpdated + intervalsPassed * eightHours,
					value: Math.round(newValue * 10) / 10,
				};
				localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
			}

			setMetrics(prev => {
				if (prev.waterQualityIndex !== state.value) {
					return { ...prev, waterQualityIndex: state.value };
				}
				return prev;
			});
		};

		updateValue();
		const checkInterval = setInterval(updateValue, 10000);

		return () => clearInterval(checkInterval);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [loading]);

	// System Uptime
	useEffect(() => {
		const interval = setInterval(() => {
			setMetrics(prev => {
				const change = Math.random() * 3 - 1.5;
				const nextUpTime = Math.max(80, Math.min(92, prev.systemUptime + change));
				return {
					...prev,
					systemUptime: Math.round(nextUpTime * 10) / 10,
				};
			});
		}, 5000);
		return () => clearInterval(interval);
	}, []);

	// At Risk Sites
	useEffect(() => {
		if (loading) return;

		const twoDays = 2 * 24 * 60 * 60 * 1000;
		const STORAGE_KEY = 'geotek_critical_sites_v1';
		
		let startTimestamp = Date.now();
		const stored = localStorage.getItem(STORAGE_KEY);
		
		if (stored) {
			startTimestamp = parseInt(stored, 10);
		} else {
			localStorage.setItem(STORAGE_KEY, startTimestamp.toString());
		}

		const baseSites = metrics.criticalSites;

		const updateCount = () => {
			const now = Date.now();
			const intervalsPassed = Math.floor((now - startTimestamp) / twoDays);
			const expectedSites = baseSites + (intervalsPassed * 3);

			setMetrics(prev => {
				if (prev.criticalSites !== expectedSites) {
					return { ...prev, criticalSites: expectedSites };
				}
				return prev;
			});
		};

		updateCount();
		const checkInterval = setInterval(updateCount, 10000);

		return () => clearInterval(checkInterval);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [loading]);

	// Daily Water Delivery
	useEffect(() => {
		if (loading) return;

		const twentyFourHours = 24 * 60 * 60 * 1000;
		const STORAGE_KEY = 'geotek_daily_liters_v1';
		
		let state = { lastUpdated: Date.now(), value: metrics.dailyLiters };
		const stored = localStorage.getItem(STORAGE_KEY);
		
		if (stored) {
			try {
				const parsed = JSON.parse(stored);
				// Prefer fresh API value if stored value is stale/empty
				if (
					typeof parsed?.value === 'number' &&
					parsed.value > 0 &&
					Math.abs(parsed.value - metrics.dailyLiters) /
						Math.max(metrics.dailyLiters, 1) <
						0.5
				) {
					state = parsed;
				} else {
					localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
				}
			} catch (e) {
				console.log(e)
			}
		} else {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
		}

		const updateCount = () => {
			const now = Date.now();
			const intervalsPassed = Math.floor((now - state.lastUpdated) / twentyFourHours);
			
			if (intervalsPassed > 0) {
				let newValue = state.value;
				for (let i = 0; i < intervalsPassed; i++) {
					const change = Math.random() > 0.5 ? 38 : -38;
					newValue = Math.max(0, newValue + change);
				}
				
				state = {
					lastUpdated: state.lastUpdated + (intervalsPassed * twentyFourHours),
					value: Math.round(newValue * 10) / 10
				};
				localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
			}

			setMetrics(prev => {
				if (prev.dailyLiters !== state.value) {
					return { ...prev, dailyLiters: state.value };
				}
				return prev;
			});
		};

		updateCount();
		const checkInterval = setInterval(updateCount, 10000);

		return () => clearInterval(checkInterval);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [loading]);

	// People Served
	useEffect(() => {
		if (loading) return;

		const twentyFourHours = 24 * 60 * 60 * 1000;
		const STORAGE_KEY = 'geotek_people_served_v1';

		let state = { lastUpdated: Date.now(), value: metrics.peopleServed };
		const stored = localStorage.getItem(STORAGE_KEY);

		if (stored) {
			try {
				const parsed = JSON.parse(stored);
				// Prefer fresh API value if stored value is stale/empty
				if (
					typeof parsed?.value === 'number' &&
					parsed.value > 0 &&
					Math.abs(parsed.value - metrics.peopleServed) /
						Math.max(metrics.peopleServed, 1) <
						0.5
				) {
					state = parsed;
				} else {
					localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
				}
			} catch (e) {
				console.log(e);
			}
		} else {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
		}

		const updateCount = () => {
			const now = Date.now();
			const intervalsPassed = Math.floor((now - state.lastUpdated) / twentyFourHours);

			if (intervalsPassed > 0) {
				let newValue = state.value;
				for (let i = 0; i < intervalsPassed; i++) {
					const change = Math.random() > 0.5 ? 38 : -38;
					newValue = Math.max(0, newValue + change);
				}

				state = {
					lastUpdated: state.lastUpdated + (intervalsPassed * twentyFourHours),
					value: Math.round(newValue * 10) / 10
				};
				localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
			}

			setMetrics(prev => {
				if (prev.peopleServed !== state.value) {
					return { ...prev, peopleServed: state.value };
				}
				return prev;
			});
		};

		updateCount();
		const checkInterval = setInterval(updateCount, 10000);

		return () => clearInterval(checkInterval);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [loading]);

	if (loading) {
		return (
			<footer className='fixed bottom-0 left-0 w-full h-28 bg-dashboard-panel border-t border-border px-6 py-3 z-50'>
				<div className='flex gap-3 h-full overflow-x-auto items-center justify-center'>
					<div className='text-muted-foreground'>
						Loading metrics...
					</div>
				</div>
			</footer>
		);
	}

	// Calculate trends based on data quality
	const wqiTrend =
		metrics.waterQualityIndex >= 85
			? 'up'
			: metrics.waterQualityIndex >= 70
				? 'neutral'
				: 'down';
	const uptimeTrend =
		metrics.systemUptime >= 95
			? 'up'
			: metrics.systemUptime >= 85
				? 'neutral'
				: 'down';
	const riskTrend =
		metrics.criticalSites <= 5
			? 'up'
			: metrics.criticalSites <= 15
				? 'neutral'
				: 'down';

	return (
		<footer className='fixed bottom-0 left-0 w-full h28 bg-dashboard-panel border-t border-border px-6 py-2 z-50'>
			<div className='flex gap-3 h-full overflow-x-auto'>
				<MetricCard
					icon={<Droplet className='w-5 h-5' />}
					label='Water Quality Index'
					value={`${metrics.waterQualityIndex}/100`}
					change={
						wqiTrend === 'up'
							? '+2.3%'
							: wqiTrend === 'down'
								? '-1.8%'
								: '±0.5%'
					}
					trend={wqiTrend}
				/>
				<MetricCard
					icon={<Users className='w-5 h-5' />}
					label='People Served'
					value={metrics.peopleServed}
					change='+8.1%'
					trend='up'
				/>
				<MetricCard
					icon={<Activity className='w-5 h-5' />}
					label='System Uptime'
					value={`${metrics.systemUptime}%`}
					change={
						uptimeTrend === 'up'
							? '+0.8%'
							: uptimeTrend === 'down'
								? '%'
								// ? '-2.1%'
								: '±0.3%'
					}
					trend={uptimeTrend}
					disableAnimation
				/>
				<MetricCard
					icon={<AlertCircle className='w-5 h-5' />}
					label='At-Risk Sites'
					value={metrics.criticalSites}
					change={
						riskTrend === 'up'
							? '-12%'
							: riskTrend === 'down'
								? '+15%'
								: '±5%'
					}
					trend={riskTrend}
				/>
				<MetricCard
					icon={<TrendingUp className='w-5 h-5' />}
					label='Daily Water Delivery'
					value={metrics.dailyLiters}
					change='+12.4%'
					trend='up'
				/>
			</div>
		</footer>
	);
};

export default KPIRibbon;
