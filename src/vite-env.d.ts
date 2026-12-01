/// <reference types="vite/client" />
/// <reference types="google.maps" />

interface ImportMetaEnv {
	readonly GOOGLE_SERVICE_ACCOUNT_KEY: string;
	readonly VITE_GOOGLE_MAPS_API_KEY: string;
	readonly GEOTEK_MONITOR_DATA_SET_URL: string;
	readonly DISABLE_DEVTOOLS_GUARD?: "true" | "false";
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
