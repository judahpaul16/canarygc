// Temporary flight restrictions for the operating area, surfaced as persistent
// notifications that stay until the operator dismisses them. Dismissals are
// remembered so a notice never nags twice.

import { m } from '$lib/paraglide/messages';
import { pointInPolygon, pointToSegmentMeters, type LatLon } from './geo';

export interface Notam {
  id: string;
  type: string;
  description: string;
  link: string;
  ceiling?: string;
  ceilingM?: number;
  floor?: string;
  effective?: string;
  facility?: string;
  // The largest area, which the show-on-map action frames.
  boundary?: [number, number][];
  // Every area of the notice, each with its own ceiling. A TFR can publish
  // several (a VIP inner and outer ring, a launch's hazard boxes).
  areas?: TfrArea[];
}

export interface TfrArea {
  boundary: [number, number][];
  ceilingM?: number;
}

const DISMISSED_KEY = 'notams.dismissed';
// Old dismissals age out of storage once the list grows past this; an expired
// TFR stops being served long before its id cycles back.
const DISMISSED_CAP = 300;

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
];

export function tfrLink(id: string): string {
  return `https://tfr.faa.gov/download/detail_${id.replace(/\//g, '_')}.xml`;
}

// Each area's outer ring, or the single boundary of a notice built without areas.
export function tfrRings(n: Notam): [number, number][][] {
  if (n.areas?.length) return n.areas.map((a) => a.boundary);
  return n.boundary ? [n.boundary] : [];
}

// Every current FAA TFR as GeoJSON, one feature per area with its floor,
// ceiling, and UTC window, rebuilt hourly from tfr.faa.gov. Polygons include
// circles already drawn out, so no per-notice detail fetch is needed.
export const TFR_FEED_URL =
  'https://raw.githubusercontent.com/Mattbusel/faa-tfr-geojson/data/tfr.geojson';

const FT_TO_M = 0.3048;

interface TfrFeatureProps {
  notam_id?: string;
  type?: string;
  description?: string;
  facility?: string;
  floor_ft?: number | null;
  floor_ref?: string | null;
  ceiling_ft?: number | null;
  ceiling_ref?: string | null;
  effective_utc?: string | null;
  expires_utc?: string | null;
}

interface TfrFeature {
  geometry?: { type?: string; coordinates?: unknown } | null;
  properties?: TfrFeatureProps | null;
}

function altitudeLabel(ft?: number | null, ref?: string | null): string | undefined {
  if (ft === undefined || ft === null || !Number.isFinite(ft)) return undefined;
  return ref ? `${ft} ft ${ref}` : `${ft} ft`;
}

// Feed times are UTC ISO strings, rendered as "Dec 14 20:30".
function shortTime(iso?: string | null): string | undefined {
  if (!iso) return undefined;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return undefined;
  const [, , mo, d, hh, mm] = m;
  return `${MONTHS[parseInt(mo, 10) - 1]} ${parseInt(d, 10)} ${hh}:${mm}`;
}

// Outer rings of a Polygon or MultiPolygon, as [lon, lat] pairs.
function outerRings(geometry: TfrFeature['geometry']): [number, number][][] {
  const coords = geometry?.coordinates;
  if (!Array.isArray(coords)) return [];
  const polygons = geometry?.type === 'MultiPolygon' ? coords : geometry?.type === 'Polygon' ? [coords] : [];
  const rings: [number, number][][] = [];
  for (const polygon of polygons) {
    const outer = Array.isArray(polygon) ? polygon[0] : undefined;
    if (!Array.isArray(outer)) continue;
    const ring = outer
      .filter((p): p is [number, number] => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      .map(([lon, lat]) => [lon, lat] as [number, number]);
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

function ringNear(point: LatLon, ring: [number, number][], radiusM: number): boolean {
  if (pointInPolygon(point, [ring])) return true;
  for (let i = 0; i < ring.length; i++) {
    const [lonA, latA] = ring[i];
    const [lonB, latB] = ring[(i + 1) % ring.length];
    if (pointToSegmentMeters(point, { lat: latA, lon: lonA }, { lat: latB, lon: lonB }) <= radiusM) {
      return true;
    }
  }
  return false;
}

function ringExtent(ring: [number, number][]): number {
  const lons = ring.map(([lon]) => lon);
  const lats = ring.map(([, lat]) => lat);
  return (Math.max(...lons) - Math.min(...lons)) * (Math.max(...lats) - Math.min(...lats));
}

// The TFRs with an area inside or within radiusM of the point that have not
// expired, one notice per NOTAM with all of its areas.
export function tfrNoticesNear(
  geojson: unknown,
  point: LatLon,
  radiusM: number,
  now: number = Date.now()
): Notam[] {
  const features = (geojson as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  const byId = new Map<string, { props: TfrFeatureProps[]; rings: [number, number][][] }>();
  for (const feature of features as TfrFeature[]) {
    const props = feature?.properties;
    if (!props?.notam_id) continue;
    if (props.expires_utc && Date.parse(props.expires_utc) <= now) continue;
    const rings = outerRings(feature.geometry);
    if (!rings.some((ring) => ringNear(point, ring, radiusM))) continue;
    const entry = byId.get(props.notam_id) ?? { props: [], rings: [] };
    for (const ring of rings) {
      entry.props.push(props);
      entry.rings.push(ring);
    }
    byId.set(props.notam_id, entry);
  }
  return [...byId.entries()].map(([id, { props, rings }]) => {
    const first = props[0];
    let top = 0;
    let low = 0;
    let largest = 0;
    props.forEach((p, i) => {
      if ((p.ceiling_ft ?? -1) > (props[top].ceiling_ft ?? -1)) top = i;
      if ((p.floor_ft ?? Infinity) < (props[low].floor_ft ?? Infinity)) low = i;
      if (ringExtent(rings[i]) > ringExtent(rings[largest])) largest = i;
    });
    const ceilingFt = props[top].ceiling_ft;
    const floorFt = props[low].floor_ft;
    const from = shortTime(first.effective_utc);
    const to = shortTime(first.expires_utc);
    return {
      id,
      type: first.type ?? 'TFR',
      description: first.description ?? '',
      link: tfrLink(id),
      ceiling: altitudeLabel(ceilingFt, props[top].ceiling_ref),
      ceilingM: typeof ceilingFt === 'number' ? ceilingFt * FT_TO_M : undefined,
      floor: floorFt ? altitudeLabel(floorFt, props[low].floor_ref) : undefined,
      effective: from && to ? `${from} to ${to} UTC` : undefined,
      facility: first.facility ?? undefined,
      boundary: rings[largest],
      areas: rings.map((boundary, i) => ({
        boundary,
        ...(typeof props[i].ceiling_ft === 'number' ? { ceilingM: (props[i].ceiling_ft as number) * FT_TO_M } : {})
      }))
    };
  });
}

export function unseenNotams(items: Notam[], dismissed: ReadonlySet<string>): Notam[] {
  return items.filter((n) => !dismissed.has(n.id));
}

export function notamDetailLine(n: Notam): string {
  const parts: string[] = [];
  if (n.floor && n.ceiling) parts.push(m.notam_range({ floor: n.floor, ceiling: n.ceiling }));
  else if (n.ceiling) parts.push(m.notam_up_to({ ceiling: n.ceiling }));
  if (n.effective) parts.push(n.effective);
  if (n.facility) parts.push(m.notam_center({ facility: n.facility }));
  return parts.join(' · ');
}

// The FAA description tails with a verbose date range the detail line already
// states precisely, so only the leading place stays.
export function cleanTfrDescription(desc: string): string {
  return desc.replace(/,?\s*(Sun|Mon|Tue|Wed|Thu|Fri|Sat)[a-z]*,.*$/, '').trim();
}

export function loadDismissedNotams(): Set<string> {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const raw = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.filter((v) => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

export function recordDismissedNotam(id: string): void {
  if (typeof localStorage === 'undefined') return;
  const ids = [...loadDismissedNotams()];
  if (!ids.includes(id)) ids.push(id);
  localStorage.setItem(DISMISSED_KEY, JSON.stringify(ids.slice(-DISMISSED_CAP)));
}
