// Basemap tile sources for the 2D map. With a MapTiler key the map uses
// MapTiler's rich raster styles (a proper dark map and a labeled hybrid
// satellite); without one it falls back to keyless sources. Any mode can be
// overridden with a custom XYZ tile URL from the Integrations settings.

const OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const openFreeMapStyle = (name: string) => `https://tiles.openfreemap.org/styles/${name}`;
const OPENFREEMAP_DARK_URL = openFreeMapStyle('dark');
// Google hybrid: satellite imagery with roads and labels, no key required.
const GOOGLE_HYBRID_URL = 'https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}';

const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const CARTO_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';
const MAPTILER_ATTR =
  '&copy; <a href="https://www.maptiler.com/copyright/">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const GOOGLE_ATTR = 'Imagery &copy; <a href="https://www.google.com/maps">Google</a>';
const OPENFREEMAP_ATTR =
  '<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const ESRI_ATTR = 'Tiles &copy; <a href="https://www.esri.com">Esri</a>';
const OPENTOPOMAP_ATTR = `${OSM_ATTR}, SRTM, &copy; <a href="https://opentopomap.org">OpenTopoMap</a>`;
const USGS_ATTR = 'Imagery: <a href="https://www.usgs.gov">USGS</a>';

export function attributionFor(url: string): string {
  if (url.includes('api.maptiler.com')) return MAPTILER_ATTR;
  if (url.includes('google.com/vt')) return GOOGLE_ATTR;
  if (url.includes('tiles.openfreemap.org')) return OPENFREEMAP_ATTR;
  if (url.includes('basemaps.cartocdn.com')) return CARTO_ATTR;
  if (url.includes('opentopomap.org')) return OPENTOPOMAP_ATTR;
  if (url.includes('tile.openstreetmap.org')) return OSM_ATTR;
  if (url.includes('arcgisonline.com')) return ESRI_ATTR;
  if (url.includes('basemap.nationalmap.gov')) return USGS_ATTR;
  return '';
}

export function isVectorStyle(url: string): boolean {
  return !url.includes('{z}');
}

function needsMissingCartoKey(url: string): boolean {
  return url.includes('basemaps.cartocdn.com') && !/[?&]key=[^&]/.test(url);
}

// Builds a MapTiler raster tile URL for a style. MapTiler styles need a key,
// so they surface as presets only once one is set.
export function maptilerTileUrl(style: string, key: string, ext = 'png'): string {
  return `https://api.maptiler.com/maps/${style}/256/{z}/{x}/{y}.${ext}?key=${key}`;
}

// The deepest zoom each source actually serves. Set as a layer's maxNativeZoom
// so Leaflet upscales tiles past it rather than showing blank squares.
export function nativeMaxZoom(url: string): number {
  if (url.includes('api.maptiler.com')) return 22;
  if (url.includes('google.com/vt')) return 21;
  if (url.includes('basemaps.cartocdn.com')) return 20;
  if (url.includes('tile.openstreetmap.org')) return 19;
  if (url.includes('opentopomap.org')) return 17;
  if (url.includes('basemap.nationalmap.gov')) return 16;
  if (url.includes('arcgisonline.com/ArcGIS/rest/services/Canvas/')) return 16;
  if (url.includes('arcgisonline.com')) return 19;
  return 19;
}

// Free, keyless tile sources offered as presets in the Integrations dropdowns.
export const TILE_PRESETS: Record<'light' | 'dark' | 'satellite', { label: string; url: string }[]> = {
  light: [
    { label: 'OpenStreetMap', url: OSM_URL },
    { label: 'OpenFreeMap Liberty', url: openFreeMapStyle('liberty') },
    { label: 'OpenFreeMap Bright', url: openFreeMapStyle('bright') },
    { label: 'OpenFreeMap Positron', url: openFreeMapStyle('positron') },
    { label: 'Esri Topographic', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}' },
    { label: 'Esri Streets', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}' },
    { label: 'Esri Light Gray', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}' },
    { label: 'OpenTopoMap', url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png' }
  ],
  dark: [
    { label: 'OpenFreeMap Dark', url: OPENFREEMAP_DARK_URL },
    { label: 'OpenFreeMap Fiord', url: openFreeMapStyle('fiord') },
    { label: 'Esri Dark Gray', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}' }
  ],
  satellite: [
    { label: 'Google Hybrid', url: GOOGLE_HYBRID_URL },
    { label: 'Google Satellite', url: 'https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}' },
    { label: 'Esri World Imagery', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}' },
    { label: 'USGS Imagery', url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}' }
  ]
};

// MapTiler raster styles surfaced as presets when a key is set. Each entry
// becomes a URL through maptilerTileUrl with the operator's key.
export const MAPTILER_PRESETS: Record<'light' | 'dark' | 'satellite', { label: string; style: string; ext?: string }[]> = {
  light: [
    { label: 'MapTiler Streets', style: 'streets-v2' },
    { label: 'MapTiler Basic', style: 'basic-v2' },
    { label: 'MapTiler Bright', style: 'bright-v2' },
    { label: 'MapTiler Dataviz', style: 'dataviz' },
    { label: 'MapTiler Topo', style: 'topo-v2' },
    { label: 'MapTiler Outdoor', style: 'outdoor-v2' },
    { label: 'MapTiler Winter', style: 'winter-v2' }
  ],
  dark: [
    { label: 'MapTiler Streets Dark', style: 'streets-v2-dark' },
    { label: 'MapTiler Basic Dark', style: 'basic-v2-dark' },
    { label: 'MapTiler Dataviz Dark', style: 'dataviz-dark' },
    { label: 'MapTiler Topo Dark', style: 'topo-v2-dark' },
    { label: 'MapTiler Outdoor Dark', style: 'outdoor-v2-dark' }
  ],
  satellite: [
    { label: 'MapTiler Hybrid', style: 'hybrid', ext: 'jpg' },
    { label: 'MapTiler Satellite', style: 'satellite', ext: 'jpg' }
  ]
};

export interface TileConfig {
  maptilerKey?: string;
  lightUrl?: string;
  darkUrl?: string;
  satelliteUrl?: string;
}

export interface TileSources {
  light: string;
  dark: string;
  satellite: string;
}

function usableOverride(url: string | undefined): string {
  const trimmed = url?.trim() ?? '';
  return needsMissingCartoKey(trimmed) ? '' : trimmed;
}

export function resolveTiles(config: TileConfig = {}): TileSources {
  const key = config.maptilerKey?.trim() || '';
  return {
    light: usableOverride(config.lightUrl) || (key ? maptilerTileUrl('streets-v2', key) : OSM_URL),
    dark: usableOverride(config.darkUrl) || (key ? maptilerTileUrl('streets-v2-dark', key) : OPENFREEMAP_DARK_URL),
    satellite: usableOverride(config.satelliteUrl) || (key ? maptilerTileUrl('hybrid', key, 'jpg') : GOOGLE_HYBRID_URL)
  };
}
