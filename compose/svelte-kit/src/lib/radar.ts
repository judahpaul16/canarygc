const NOAA_RADAR_WMS = 'https://opengeo.ncep.noaa.gov/geoserver/ows';

const REGIONS = ['conus', 'alaska', 'hawaii', 'carib', 'guam'];

export const RADAR_REFRESH_MS = 5 * 60 * 1000;
export const RADAR_NATIVE_MAX_ZOOM = 8;
export const RADAR_OPACITY = 0.55;
export const RADAR_ATTRIBUTION = 'Radar: <a href="https://radar.weather.gov" target="_blank" rel="noopener">NOAA/NWS</a>';

export const RADAR_WMS_PARAMS = {
  layers: REGIONS.map((r) => `${r}:${r}_bref_qcd`).join(','),
  styles: '',
  format: 'image/png',
  transparent: true,
  version: '1.1.1'
};

export const radarFrame = (nowMs: number): number => Math.floor(nowMs / RADAR_REFRESH_MS);

export function radarWmsUrl(frame: number): string {
  return `${NOAA_RADAR_WMS}?frame=${frame}`;
}

export function radarTileTemplate(frame: number): string {
  const { transparent, ...rest } = RADAR_WMS_PARAMS;
  const query = new URLSearchParams({
    ...rest,
    transparent: String(transparent),
    service: 'WMS',
    request: 'GetMap',
    srs: 'EPSG:3857',
    width: '256',
    height: '256'
  });
  return `${radarWmsUrl(frame)}&${query}&bbox={bbox-epsg-3857}`;
}
