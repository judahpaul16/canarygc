// Temporary flight restrictions for the operating area, surfaced as persistent
// notifications that stay until the operator dismisses them. Dismissals are
// remembered so a notice never nags twice.

import { m } from '#lib/paraglide/messages.js';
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

// Every current TFR area as a map polygon, published by the FAA's TFR
// geoserver (the layer behind the map at tfr.faa.gov). It has the title, type,
// and center but no altitudes or times; those come from each notice's detail
// file, fetched only for the notices near the vehicle.
export const TFR_WFS_URL =
  'https://tfr.faa.gov/geoserver/TFR/ows?service=WFS&version=1.1.0&request=GetFeature' +
  '&typeName=TFR:V_TFR_LOC&maxFeatures=1000&outputFormat=application/json&srsName=EPSG:4326';

const FT_TO_M = 0.3048;
const NM_TO_M = 1852;
// Vertical references in the detail file: height above ground, altitude above
// sea level, and standard pressure (flight levels).
const VERTICAL_REF: Record<string, string> = { HEI: 'AGL', ALT: 'MSL', STD: 'MSL', W84: 'MSL' };

interface WfsFeature {
  geometry?: { type?: string; coordinates?: unknown } | null;
  properties?: { NOTAM_KEY?: string; TITLE?: string; LEGAL?: string; CNS_LOCATION_ID?: string } | null;
}

// A notice as the geoserver lists it: every polygon published under its id.
export interface TfrListing {
  id: string;
  type: string;
  description: string;
  facility?: string;
  rings: [number, number][][];
}

export interface TfrDetailArea {
  rings: [number, number][][];
  floorFt?: number;
  floorRef?: string;
  ceilingFt?: number;
  ceilingRef?: string;
}

export interface TfrDetail {
  effective?: string;
  expires?: string;
  areas: TfrDetailArea[];
}

function altitudeLabel(ft?: number, ref?: string): string | undefined {
  if (ft === undefined || !Number.isFinite(ft)) return undefined;
  return ref ? `${ft} ft ${ref}` : `${ft} ft`;
}

// Detail times are UTC ISO strings, rendered as "Dec 14 20:30".
function shortTime(iso?: string): string | undefined {
  if (!iso) return undefined;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return undefined;
  const [, , mo, d, hh, mm] = m;
  return `${MONTHS[parseInt(mo, 10) - 1]} ${parseInt(d, 10)} ${hh}:${mm}`;
}

function tags(xml: string, tag: string): string[] {
  return [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
}

function first(xml: string, tag: string): string | undefined {
  return tags(xml, tag)[0]?.trim();
}

function num(s?: string): number | undefined {
  const v = s === undefined ? NaN : parseFloat(s);
  return Number.isFinite(v) ? v : undefined;
}

// "38.4000N" or "110.7000W" to signed degrees.
function coord(s?: string): number | undefined {
  const m = (s ?? '').trim().match(/^(\d+(?:\.\d+)?)([NSEW])$/);
  if (!m) return undefined;
  const v = parseFloat(m[1]);
  return m[2] === 'S' || m[2] === 'W' ? -v : v;
}

function utc(s?: string): string | undefined {
  return s ? (s.endsWith('Z') ? s : `${s}Z`) : undefined;
}

// A circle drawn out as a closed [lon, lat] ring on a spherical earth.
function circleRing(lat: number, lon: number, radiusM: number, n = 72): [number, number][] {
  const r = 6371008.8;
  const la = (lat * Math.PI) / 180;
  const lo = (lon * Math.PI) / 180;
  const d = radiusM / r;
  const ring: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const b = (2 * Math.PI * i) / n;
    const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    ring.push([(lo2 * 180) / Math.PI, (la2 * 180) / Math.PI]);
  }
  ring.push(ring[0]);
  return ring;
}

function radiusMeters(value: number, unit?: string): number {
  if (unit === 'KM') return value * 1000;
  if (unit === 'FT') return value * FT_TO_M;
  if (unit === 'M') return value;
  return value * NM_TO_M;
}

// Flight levels are hundreds of feet.
function feet(value?: number, unit?: string): number | undefined {
  if (value === undefined) return undefined;
  return unit === 'FL' ? value * 100 : value;
}

// Each area of an FAA TFR detail file (XNOTAM XML) with its own shape, floor,
// and ceiling. A shape is a merged vertex list, or a center and radius drawn
// out as a circle.
export function parseTfrDetail(xml: string): TfrDetail {
  const groups = tags(xml, 'TFRAreaGroup');
  const areas: TfrDetailArea[] = [];
  for (const g of groups.length ? groups : [xml]) {
    const rings: [number, number][][] = [];
    for (const merged of tags(g, 'abdMergedArea')) {
      const ring: [number, number][] = [];
      for (const v of tags(merged, 'Avx')) {
        const lon = coord(first(v, 'geoLong'));
        const lat = coord(first(v, 'geoLat'));
        if (lon !== undefined && lat !== undefined) ring.push([lon, lat]);
      }
      if (ring.length >= 3) rings.push(ring);
    }
    if (!rings.length) {
      const radius = num(first(g, 'valRadiusArc'));
      const center = tags(g, 'Avx')[0];
      const lat = coord(center && first(center, 'geoLat'));
      const lon = coord(center && first(center, 'geoLong'));
      if (radius && lat !== undefined && lon !== undefined) {
        rings.push(circleRing(lat, lon, radiusMeters(radius, first(g, 'uomRadiusArc'))));
      }
    }
    const floorCode = first(g, 'codeDistVerLower');
    const ceilingCode = first(g, 'codeDistVerUpper');
    areas.push({
      rings,
      floorFt: feet(num(first(g, 'valDistVerLower')), first(g, 'uomDistVerLower')),
      floorRef: floorCode ? (VERTICAL_REF[floorCode] ?? floorCode) : undefined,
      ceilingFt: feet(num(first(g, 'valDistVerUpper')), first(g, 'uomDistVerUpper')),
      ceilingRef: ceilingCode ? (VERTICAL_REF[ceilingCode] ?? ceilingCode) : undefined
    });
  }
  return {
    effective: utc(first(xml, 'dateEffective')),
    expires: utc(first(xml, 'dateExpire')),
    areas: areas.filter((a) => a.rings.length)
  };
}

// Outer rings of a Polygon or MultiPolygon, as [lon, lat] pairs.
function outerRings(geometry: WfsFeature['geometry']): [number, number][][] {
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

// The geoserver's notices with a polygon inside or within radiusM of the
// point, each with every polygon published under its id. The key reads
// "6/2194-1-FDC-F"; the NOTAM id is the part before the first dash.
export function tfrListingsNear(wfs: unknown, point: LatLon, radiusM: number): TfrListing[] {
  const features = (wfs as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  const byId = new Map<string, TfrListing>();
  for (const feature of features as WfsFeature[]) {
    const props = feature?.properties;
    const id = props?.NOTAM_KEY?.split('-')[0];
    if (!id) continue;
    const rings = outerRings(feature.geometry);
    const entry = byId.get(id) ?? {
      id,
      type: props?.LEGAL ?? 'TFR',
      description: props?.TITLE ?? '',
      facility: props?.CNS_LOCATION_ID || undefined,
      rings: []
    };
    entry.rings.push(...rings);
    byId.set(id, entry);
  }
  return [...byId.values()].filter((l) => l.rings.some((ring) => ringNear(point, ring, radiusM)));
}

// One notice from its geoserver listing and, when it loaded, its detail file.
// The detail's areas carry each area's own shape and ceiling; without it the
// geoserver polygons stand in with no altitudes. Expired notices return null.
export function tfrNotice(listing: TfrListing, detail?: TfrDetail, now: number = Date.now()): Notam | null {
  if (detail?.expires && Date.parse(detail.expires) <= now) return null;
  const areas: TfrDetailArea[] = detail?.areas.length ? detail.areas : listing.rings.map((ring) => ({ rings: [ring] }));
  const rings = areas.flatMap((a) => a.rings);
  if (!rings.length) return null;
  let top: TfrDetailArea | undefined;
  let low: TfrDetailArea | undefined;
  for (const a of areas) {
    if (a.ceilingFt !== undefined && (top?.ceilingFt === undefined || a.ceilingFt > top.ceilingFt)) top = a;
    if (a.floorFt !== undefined && (low?.floorFt === undefined || a.floorFt < low.floorFt)) low = a;
  }
  const largest = rings.reduce((best, ring) => (ringExtent(ring) > ringExtent(best) ? ring : best));
  const from = shortTime(detail?.effective);
  const to = shortTime(detail?.expires);
  return {
    id: listing.id,
    type: listing.type,
    description: listing.description,
    link: tfrLink(listing.id),
    ceiling: altitudeLabel(top?.ceilingFt, top?.ceilingRef),
    ceilingM: top?.ceilingFt !== undefined ? top.ceilingFt * FT_TO_M : undefined,
    // A surface floor goes unsaid; the detail line then reads "Up to ...".
    floor: low?.floorFt ? altitudeLabel(low.floorFt, low.floorRef) : undefined,
    effective: from && to ? `${from} to ${to} UTC` : undefined,
    facility: listing.facility,
    boundary: largest,
    areas: areas.flatMap((a) =>
      a.rings.map((boundary) => ({
        boundary,
        ...(a.ceilingFt !== undefined ? { ceilingM: a.ceilingFt * FT_TO_M } : {})
      }))
    )
  };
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
