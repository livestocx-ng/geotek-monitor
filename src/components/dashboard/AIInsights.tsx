import {useEffect, useState} from 'react';
import {Brain, AlertTriangle, Droplets, Users} from 'lucide-react';
import {Card} from '@/components/ui/card';
import {Badge} from '@/components/ui/badge';

interface AIInsightsProps {
	selectedState: string | null;
}

interface Insight {
	type: string;
	severity: 'high' | 'medium' | 'low';
	title: string;
	description: string;
	generatedAt: string;
}

interface InsightsPayload {
	insights: Insight[];
	summary: {sites: number; states: number; peopleServed: number};
	generatedAt: string;
	scope: string | null;
}

const REFRESH_MS = 5 * 60 * 1000;

const formatAge = (iso: string, now: number) => {
	const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
	if (minutes < 1) return 'Data updated just now';
	if (minutes < 60) return `Data updated ${minutes} min ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `Data updated ${hours} h ago`;
	return `Data updated ${new Date(iso).toLocaleDateString()}`;
};

const AIInsights = ({selectedState}: AIInsightsProps) => {
	const [data, setData] = useState<InsightsPayload | null>(null);
	const [error, setError] = useState(false);
	const [now, setNow] = useState(() => Date.now());

	useEffect(() => {
		let cancelled = false;

		const load = async () => {
			try {
				const query = selectedState
					? `?state=${encodeURIComponent(selectedState)}`
					: '';
				const response = await fetch(`/api/insights${query}`);
				if (!response.ok) {
					throw new Error(`Insights API failed: ${response.status}`);
				}
				const payload = (await response.json()) as InsightsPayload;
				if (!cancelled) {
					setData(payload);
					setError(false);
				}
			} catch (err) {
				console.error('Error loading insights:', err);
				if (!cancelled) setError(true);
			}
		};

		load();
		const refresh = setInterval(load, REFRESH_MS);
		return () => {
			cancelled = true;
			clearInterval(refresh);
		};
	}, [selectedState]);

	useEffect(() => {
		const tick = setInterval(() => setNow(Date.now()), 60000);
		return () => clearInterval(tick);
	}, []);

	const getIcon = (type: string) => {
		switch (type) {
			case 'alert':
				return <AlertTriangle className='w-4 h-4' />;
			case 'scarcity':
				return <Droplets className='w-4 h-4' />;
			case 'impact':
				return <Users className='w-4 h-4' />;
			default:
				return <Brain className='w-4 h-4' />;
		}
	};

	const getSeverityColor = (severity: string) => {
		switch (severity) {
			case 'high':
				return 'text-metric-danger';
			case 'medium':
				return 'text-metric-warning';
			default:
				return 'text-metric-info';
		}
	};

	return (
		<aside className='absolute top-16 right-0 w-96  bg-white border-l border-border flex flex-col h-full'>
			<div className='p-4 border-b border-border'>
				<div className='flex items-center gap-2 mb-2'>
					<Brain className='w-7 h-7 text-blue-900 animate-pulse-glow' />
					<h2 className='text-lg font-semibold text-blue-900'>
						Site Insights
					</h2>
				</div>
				<p className='text-xs text-muted-foreground'>
					{selectedState
						? `Alerts derived from the latest data for ${selectedState}`
						: 'Alerts derived from the latest site data'}
				</p>
			</div>

			<div className='flex-1 overflow-auto h-full pb-60'>
				<div className='p-4 space-y-3'>
					{!data && !error && (
						<p className='text-xs text-muted-foreground'>
							Loading insights...
						</p>
					)}
					{error && !data && (
						<p className='text-xs text-muted-foreground'>
							Insights are currently unavailable.
						</p>
					)}
					{data && data.insights.length === 0 && (
						<p className='text-xs text-muted-foreground'>
							{selectedState
								? `No site data available for ${selectedState}.`
								: 'No insights available.'}
						</p>
					)}
					{data?.insights.map((insight, index) => (
						<Card
							key={`${insight.title}-${index}`}
							className='p-4 bg-dashboard-elevated hover:bg-dashboard-panel transition-colors cursor-pointer border-l-2'
							style={{
								borderLeftColor: `hsl(var(--metric-${
									insight.severity === 'high'
										? 'danger'
										: insight.severity === 'medium'
										? 'warning'
										: 'info'
								}))`,
							}}
						>
							<div className='flex items-start gap-3'>
								<div
									className={getSeverityColor(
										insight.severity
									)}
								>
									{getIcon(insight.type)}
								</div>
								<div className='flex-1 min-w-0'>
									<div className='flex items-start justify-between gap-2 mb-1'>
										<h3 className='text-sm font-semibold leading-tight text-blue-900'>
											{insight.title}
										</h3>
										<Badge
											variant='outline'
											className='text-[10px] shrink-0'
										>
											{insight.severity.toUpperCase()}
										</Badge>
									</div>
									<p className='text-xs text-muted-foreground mb-2'>
										{insight.description}
									</p>
									<div className='text-[10px] text-muted-foreground'>
										{formatAge(insight.generatedAt, now)}
									</div>
								</div>
							</div>
						</Card>
					))}
				</div>
				{data && data.summary.sites > 0 && (
					<div className='p-4 border-t border-border'>
						<Card className='p-3 bg-primary/10 border-primary/30'>
							<div className='flex items-start gap-2'>
								<Droplets className='w-4 h-4 text-primary shrink-0 mt-0.5' />
								<div className='text-xs'>
									<div className='font-semibold text-primary mb-1'>
										Dataset Coverage
									</div>
									<div className='text-muted-foreground'>
										{data.summary.sites.toLocaleString()}{' '}
										{data.summary.sites === 1 ? 'site' : 'sites'} 
									</div>
								</div>
							</div>
						</Card>
					</div>
				)}
			</div>
		</aside>
	);
};

export default AIInsights;
