// Shape of a site as returned by /api/sites. All values are computed on the
// server from the dataset; nothing here is hard-coded in the browser bundle.
export interface WaterSite {
	id: string;
	name: string;
	type: 'borehole' | 'treatment' | 'kiosk';
	state: string;
	coordinates: [number, number]; // [longitude, latitude]
	quality: {
		ph: number;
		turbidity: number;
		chlorine: number;
	};
	status: 'optimal' | 'warning' | 'critical';
	peopleServed: number;
	principal?: string;
	isMonitored?: boolean;
	pumpType?: string;
	contamination?: number;
	healthRisk?: string;
	recommendation?: string; // Derived server-side from the site's own readings
	scarcity?: boolean;
	// Which time-series charts exist for this site. The data itself is loaded
	// through /api/series; source spreadsheet URLs never reach the browser.
	charts?: {
		flow: boolean;
		movement: boolean;
		quality: boolean;
	};
}
