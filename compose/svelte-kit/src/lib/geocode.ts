export interface Place {
  label: string;
  lat: number;
  lon: number;
  extent: [number, number, number, number] | null;
}

const DMS_PART = String.raw`(\d{1,3}(?:\.\d+)?)\s*°?\s*(?:(\d{1,2}(?:\.\d+)?)\s*['′]\s*)?(?:(\d{1,2}(?:\.\d+)?)\s*["″]\s*)?([NSEW])`;
const DMS_PAIR = new RegExp(`^\\s*${DMS_PART}[\\s,]+${DMS_PART}\\s*$`, 'i');
const DECIMAL_PAIR = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

function dmsValue(deg: string, min: string | undefined, sec: string | undefined, hemi: string): number {
  const value = Number(deg) + Number(min ?? 0) / 60 + Number(sec ?? 0) / 3600;
  return /[SW]/i.test(hemi) ? -value : value;
}

function valid(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

export function parseCoordinates(query: string): { lat: number; lon: number } | null {
  const decimal = DECIMAL_PAIR.exec(query);
  if (decimal) {
    const lat = Number(decimal[1]);
    const lon = Number(decimal[2]);
    return valid(lat, lon) ? { lat, lon } : null;
  }
  const dms = DMS_PAIR.exec(query);
  if (!dms) return null;
  const first = dmsValue(dms[1], dms[2], dms[3], dms[4]);
  const second = dmsValue(dms[5], dms[6], dms[7], dms[8]);
  const firstIsLat = /[NS]/i.test(dms[4]);
  if (firstIsLat === /[NS]/i.test(dms[8])) return null;
  const lat = firstIsLat ? first : second;
  const lon = firstIsLat ? second : first;
  return valid(lat, lon) ? { lat, lon } : null;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, unknown>;
}

export function placeFromPhoton(feature: PhotonFeature): Place | null {
  const [lon, lat] = feature.geometry?.coordinates ?? [];
  if (typeof lat !== 'number' || typeof lon !== 'number' || !valid(lat, lon)) return null;
  const p = feature.properties ?? {};
  const text = (key: string) => (typeof p[key] === 'string' ? (p[key] as string) : '');
  const street = [text('housenumber'), text('street')].filter(Boolean).join(' ');
  const parts = [text('name'), street, text('city'), text('state'), text('country')].filter(Boolean);
  const extent = Array.isArray(p.extent) && p.extent.length === 4 && p.extent.every((n) => typeof n === 'number')
    ? (p.extent as [number, number, number, number])
    : null;
  return { label: [...new Set(parts)].join(', '), lat, lon, extent };
}

const POINT_HALF_SPAN_DEG = 0.0015;

export function focusRing(place: { lat: number; lon: number; extent?: Place['extent'] }): [number, number][] {
  const [west, north, east, south] = place.extent ?? [
    place.lon - POINT_HALF_SPAN_DEG,
    place.lat + POINT_HALF_SPAN_DEG,
    place.lon + POINT_HALF_SPAN_DEG,
    place.lat - POINT_HALF_SPAN_DEG
  ];
  return [
    [west, north],
    [east, north],
    [east, south],
    [west, south]
  ];
}
