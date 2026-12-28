import type * as Leaflet from 'leaflet';
import type { maplibreGL as MaplibreGLFactory } from '@maplibre/maplibre-gl-leaflet';
import { attributionFor, isVectorStyle, nativeMaxZoom } from './tiles';

export const MAP_MAX_ZOOM = 22;

const GOOGLE_SUBDOMAINS = ['mt0', 'mt1', 'mt2', 'mt3'];

export function createBasemapLayer(
  L: typeof Leaflet,
  maplibreGL: typeof MaplibreGLFactory,
  url: string
): Leaflet.Layer {
  const attribution = attributionFor(url);
  if (isVectorStyle(url)) {
    const options = {
      style: url,
      fadeDuration: 0,
      updateInterval: 0,
      className: url.endsWith('/styles/dark') ? 'basemap-brightened' : '',
      attributionControl: { customAttribution: attribution }
    };
    return maplibreGL(options);
  }
  return L.tileLayer(url, {
    minZoom: 0,
    maxZoom: MAP_MAX_ZOOM,
    maxNativeZoom: nativeMaxZoom(url),
    attribution,
    ...(url.includes('google.com/vt') ? { subdomains: GOOGLE_SUBDOMAINS } : {})
  });
}
