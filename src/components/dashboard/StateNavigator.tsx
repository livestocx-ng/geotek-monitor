import {useEffect, useState} from 'react';
import {Search, AlertTriangle, CheckCircle2, AlertCircle} from 'lucide-react';
import {Input} from '@/components/ui/input';
import {ScrollArea} from '@/components/ui/scroll-area';
import {Badge} from '@/components/ui/badge';
import {cn} from '@/lib/utils';

type RiskLevel = 'low' | 'medium' | 'high';

interface StateData {
	name: string;
	sites: number;
	peopleServed: number;
	riskLevel: RiskLevel;
}

// Uptime only exists for states with monitored sites (from telemetry).
type StateUptime = Record<string, {uptime: number; sitesReporting: number}>;

const REFRESH_MS = 5 * 60 * 1000;
const RISK_LEVELS: RiskLevel[] = ['low', 'medium', 'high'];

// Every figure here is computed server-side from the dataset (/api/states).
const fetchStates = async (): Promise<StateData[]> => {
	const response = await fetch('/api/states');
	if (!response.ok) throw new Error(`States API failed: ${response.status}`);

	const payload = await response.json();
	if (!Array.isArray(payload?.states)) {
		throw new Error('States API returned an invalid payload');
	}
	return payload.states.filter(
		(state: StateData) =>
			typeof state?.name === 'string' &&
			Number.isFinite(state.sites) &&
			Number.isFinite(state.peopleServed) &&
			RISK_LEVELS.includes(state.riskLevel)
	);
};

// Telemetry is slower and optional: the list renders without it.
const fetchStateUptime = async (): Promise<StateUptime> => {
	const response = await fetch('/api/telemetry');
	if (!response.ok) throw new Error(`Telemetry API failed: ${response.status}`);

	const payload = await response.json();
	return payload?.byState && typeof payload.byState === 'object'
		? payload.byState
		: {};
};

interface StateNavigatorProps {
	selectedState: string | null;
	onSelectState: (state: string) => void;
	showStateNav?: boolean;
}

const StateNavigator = ({
	selectedState,
	onSelectState,
	showStateNav = false,
}: StateNavigatorProps) => {
	const [searchTerm, setSearchTerm] = useState('');
	const [states, setStates] = useState<StateData[]>([]);
	const [stateUptime, setStateUptime] = useState<StateUptime>({});
	const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
		'loading'
	);

	useEffect(() => {
		let cancelled = false;

		const load = async () => {
			try {
				const next = await fetchStates();
				if (cancelled) return;
				setStates(next);
				setStatus('ready');
			} catch (err) {
				console.error('Error loading states:', err);
				if (!cancelled) setStatus((prev) => (prev === 'ready' ? prev : 'error'));
			}

			try {
				const uptime = await fetchStateUptime();
				if (!cancelled) setStateUptime(uptime);
			} catch (err) {
				console.error('Error loading state uptime:', err);
			}
		};

		load();
		const interval = setInterval(load, REFRESH_MS);
		return () => {
			cancelled = true;
			clearInterval(interval);
		};
	}, []);

	const filteredStates = states.filter((state) =>
		state.name.toLowerCase().includes(searchTerm.toLowerCase())
	);

	const getRiskIcon = (level: string) => {
		switch (level) {
			case 'low':
				return <CheckCircle2 className='w-4 h-4 text-metric-success' />;
			case 'medium':
				return <AlertCircle className='w-4 h-4 text-metric-warning' />;
			case 'high':
				return <AlertTriangle className='w-4 h-4 text-metric-danger' />;
			default:
				return null;
		}
	};

	const getRiskColor = (level: string) => {
		switch (level) {
			case 'low':
				return 'bg-metric-success/10 text-metric-success border-metric-success/20';
			case 'medium':
				return 'bg-metric-warning/10 text-metric-warning border-metric-warning/20';
			case 'high':
				return 'bg-metric-danger/10 text-metric-danger border-metric-danger/20';
			default:
				return '';
		}
	};

	return (
		<aside
			className={cn(
				`flex flex-col border-r border-border bg-white
         transition-transform duration-300 ease-in-out
         ${
				showStateNav
					? 'translate-x-0'
					: '-translate-x-full md:translate-x-0'
			}
         absolute md:relative top-16 left-0 z-30 md:z-auto
         w-full md:w-60 h-[calc(100vh-4rem)] md:h-screen`
			)}
		>
			{/* Header */}
			<div className='p-4 border-b border-border '>
				<h2 className='text-lg font-semibold mb-3'>State Navigator</h2>
				<div className='relative'>
					<Search className='absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground' />
					<Input
						placeholder='Search states...'
						value={searchTerm}
						onChange={(e) => setSearchTerm(e.target.value)}
						className='pl-9 bg-background/50'
					/>
				</div>
			</div>

			{/* Scrollbar added here oh */}
			<div className='flex-1 h-full overflow-auto pb-40'>
				<div className='p-2 space-y- pb-24'>
					{status !== 'ready' && (
						<div className='p-3 text-sm text-muted-foreground'>
							{status === 'error'
								? 'State data is currently unavailable.'
								: 'Loading states...'}
						</div>
					)}
					{filteredStates.map((state) => (
						<button
							key={state.name}
							onClick={() => onSelectState(state.name)}
							className={cn(
								'w-full p-3 roundedlg transition-all hover:bg-dashboard-elevated text-left border-b',
								selectedState === state.name &&
									'bg-dashboard-elevated ring-1 ring-primary/50'
							)}
						>
							<div className='flex items-start justify-between mb-2'>
								<span className='font-medium'>
									{state.name}
								</span>
								{/* {getRiskIcon(state.riskLevel)} */}
								<Badge
									variant='outline'
									className={cn(
										'text-[8px]',
										getRiskColor(state.riskLevel)
									)}
								>
									{state.riskLevel.toUpperCase()} RISK
								</Badge>
							</div>

							<div className='space-y-1.5'>
								<div className='flex items-center justify-between text-xs'>
									<span className='text-muted-foreground'>
										Sites
									</span>
									<span className='font-medium'>
										{state.sites.toLocaleString()}
									</span>
								</div>
								<div className='flex items-center justify-between text-xs'>
									<span className='text-muted-foreground'>
										People Served
									</span>
									<span className='font-medium'>
										{state.peopleServed.toLocaleString()}
									</span>
								</div>
								{stateUptime[state.name] && (
									<div className='flex items-center justify-between text-xs'>
										<span className='text-muted-foreground'>
											Uptime
										</span>
										<span className='font-medium'>
											{stateUptime[state.name].uptime}%
										</span>
									</div>
								)}
							</div>
						</button>
					))}
				</div>
			</div>
		</aside>
	);
};

export default StateNavigator;
