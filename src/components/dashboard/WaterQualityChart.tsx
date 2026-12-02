import { useState, useEffect, useCallback, useMemo } from 'react';
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { fetchSeries } from '@/lib/series';
import {
	LineChart,
	Line,
	XAxis,
	YAxis,
	CartesianGrid,
	Tooltip,
	ResponsiveContainer,
} from 'recharts';
import { Droplets, ChevronLeft, ChevronRight } from 'lucide-react';

interface WaterQualityChartProps {
	open: boolean;
	onClose: () => void;
	siteId: string;
	siteName: string;
}

interface WaterQualityData {
	timestamp: number; // epoch ms — full date + time
	tds: number; // TDS ppm (water_quality_rate)
}

interface DayGroup {
	key: string;
	label: string;
	data: WaterQualityData[];
}

const formatTimestamp = (ts: number) => {
	const date = new Date(ts);
	return date.toLocaleString('en-US', {
		month: 'short',
		day: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
	});
};

const WaterQualityChart = ({
	open,
	onClose,
	siteId,
	siteName,
}: WaterQualityChartProps) => {
	const [data, setData] = useState<WaterQualityData[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [currentDayIndex, setCurrentDayIndex] = useState(0);

	const fetchWaterQualityData = useCallback(async () => {
		if (!siteId) return;
		setLoading(true);
		setError(null);
		setData([]);

		try {
			const points = await fetchSeries(siteId, 'quality');

			if (points.length === 0) {
				setError('No valid water quality data found.');
			} else {
				setData(points.map((p) => ({ timestamp: p.timestamp, tds: p.value })));
			}
		} catch (err) {
			console.error('Error fetching water quality data:', err);
			setError('Failed to load water quality data.');
		} finally {
			setLoading(false);
		}
	}, [siteId]);

	useEffect(() => {
		if (open && siteId) {
			fetchWaterQualityData();
		}
	}, [open, siteId, fetchWaterQualityData]);

	// Group readings by calendar day
	const days = useMemo(() => {
		if (data.length === 0) return [];
		const map = new Map<string, DayGroup>();

		data.forEach((item) => {
			const d = new Date(item.timestamp);
			const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
			if (!map.has(key)) {
				map.set(key, {
					key,
					label: d.toLocaleDateString('en-US', {
						weekday: 'short',
						month: 'short',
						day: 'numeric',
						year: 'numeric',
					}),
					data: [],
				});
			}
			map.get(key)!.data.push(item);
		});

		return Array.from(map.values()).sort(
			(a, b) => a.data[0].timestamp - b.data[0].timestamp
		);
	}, [data]);

	// Default to the most recent (current) day whenever the data changes.
	useEffect(() => {
		if (days.length > 0) {
			setCurrentDayIndex(days.length - 1);
		}
	}, [days]);

	const currentDay = days[currentDayIndex];
	const dayData = currentDay ? currentDay.data : [];

	// Within a single day the axis shows the time-of-day.
	const formatTime = (ts: number) =>
		new Date(ts).toLocaleTimeString('en-US', {
			hour: '2-digit',
			minute: '2-digit',
		});

	const handlePrev = () => setCurrentDayIndex((prev) => Math.max(0, prev - 1));
	const handleNext = () =>
		setCurrentDayIndex((prev) => Math.min(days.length - 1, prev + 1));

	return (
		<Dialog open={open} onOpenChange={onClose}>
			<DialogContent className='sm:max-w-[800px] md:max-w-[90%] bg-white'>
				<DialogHeader>
					<DialogTitle className='flex items-center gap-2'>
						<Droplets className='w-5 h-5 text-blue-600' />
						Water Quality Analysis - {siteName}
					</DialogTitle>
				</DialogHeader>

				<div className='space-y-4'>
					{loading && (
						<main className='flex-1 flex flex-col relative overflow-auto items-center justify-center h-[300px]'>
							<div className='animate-spin rounded-full h-12 w-12 border-b-2 border-blue-800 mx-auto mb-4'></div>
							<div className='text-center'>
								<p className='text-muted-foreground'>
									Loading water quality data...
								</p>
							</div>
						</main>
					)}

					{error && (
						<div className='text-center py-8'>
							<p className='text-red-600 mb-4'>{error}</p>
							<Button onClick={fetchWaterQualityData} variant='outline'>
								Retry
							</Button>
						</div>
					)}

					{!loading && !error && days.length > 0 && currentDay && (
						<>
							{/* Day navigation */}
							<div className='flex items-center justify-between bg-dashboard-panelElevated border rounded-xl p-3 shadow-sm'>
								<Button
									variant='ghost'
									size='icon'
									onClick={handlePrev}
									disabled={currentDayIndex === 0}
									className='rounded-full hover:bg-blue-50 hover:text-blue-600'
								>
									<ChevronLeft className='w-5 h-5' />
								</Button>

								<div className='text-center flex flex-col items-center'>
									<h3 className='text-lg md:text-xl tracking-tight font-extrabold text-blue-900 border-b-2 border-blue-200 pb-1 px-4 mb-1'>
										{currentDay.label}
									</h3>
									{/* <p className='text-sm font-semibold uppercase tracking-widest text-muted-foreground'>
										Day {currentDayIndex + 1} of {days.length}
									</p> */}
								</div>

								<Button
									variant='ghost'
									size='icon'
									onClick={handleNext}
									disabled={currentDayIndex === days.length - 1}
									className='rounded-full hover:bg-blue-50 hover:text-blue-600'
								>
									<ChevronRight className='w-5 h-5' />
								</Button>
							</div>

							{/* Chart — TDS (ppm) over time */}
							<div className='h-80 mt-2'>
								<ResponsiveContainer width='100%' height='100%'>
									<LineChart data={dayData}>
										<CartesianGrid strokeDasharray='3 3' vertical={false} />
										<XAxis
											dataKey='timestamp'
											tickFormatter={formatTime}
											tick={{ fontSize: 12 }}
											tickMargin={10}
											minTickGap={40}
										/>
										<YAxis
											tick={{ fontSize: 12 }}
											tickMargin={10}
											domain={['auto', 'auto']}
											label={{
												value: 'TDS (ppm)',
												angle: -90,
												position: 'insideLeft',
												style: { fontSize: 12, fill: '#64748b' },
											}}
										/>
										<Tooltip
											labelFormatter={(value) =>
												`Datetime: ${formatTimestamp(value as number)}`
											}
											formatter={(value) => [`${value} ppm`, 'TDS']}
											contentStyle={{
												borderRadius: '12px',
												border: 'none',
												boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
											}}
										/>
										<Line
											type='linear'
											dataKey='tds'
											name='TDS'
											stroke='#2563eb'
											strokeWidth={2}
											dot={{ r: 3, fill: '#2563eb' }}
											activeDot={{ r: 6 }}
											isAnimationActive={false}
										/>
									</LineChart>
								</ResponsiveContainer>
							</div>

							{/* Data Source Info */}
							<div className='text-xs text-muted-foreground bg-gray-50 p-2 rounded flex justify-between'>
								<span><strong>Data Source:</strong> GeoTek Monitor System</span>
								<span>{dayData.length} active logs</span>
							</div>

							{/* Footer Actions */}
							<div className='flex justify-between items-center pt-2 border-t'>
								<Button
									variant='outline'
									onClick={onClose}
									className='flex items-center gap-2'
								>
									← Close Viewer
								</Button>
							</div>
						</>
					)}

					{!loading && !error && days.length === 0 && (
						<div className='text-center py-10'>
							<p className='text-muted-foreground'>No water quality data found for this site.</p>
						</div>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
};

export default WaterQualityChart;
