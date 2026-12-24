import { bearingDegrees, haversineMeters, type LatLon } from './geo';

export type FlightCategory = 'VFR' | 'MVFR' | 'IFR' | 'LIFR';

export type CeilingFtAgl = number | 'none' | 'unreported';

export interface CloudLayer {
  cover: string;
  baseFt: number | null;
}

interface SkyWind {
  visibilitySm: string | null;
  ceiling: CeilingFtAgl;
  windDir: number | 'VRB' | null;
  windKt: number | null;
  gustKt: number | null;
  weather: string | null;
  clouds: CloudLayer[];
}

export interface Metar extends SkyWind {
  station: string;
  name: string;
  observedAt: number;
  distanceM: number;
  bearingDeg: number;
  category: FlightCategory | null;
  tempC: number | null;
  dewpointC: number | null;
  altimeterHpa: number | null;
  raw: string;
}

export interface TafPeriod extends SkyWind {
  from: number;
  to: number;
  change: string | null;
  probability: number | null;
}

export interface Taf {
  station: string;
  name: string;
  distanceM: number;
  bearingDeg: number;
  raw: string;
  periods: TafPeriod[];
}

export interface ModelWeather {
  tempC: number | null;
  humidityPct: number | null;
  dewpointC: number | null;
  visibilityM: number | null;
  cloudPct: number | null;
  cloudLowPct: number | null;
  cloudMidPct: number | null;
  cloudHighPct: number | null;
  windMs: number | null;
  windDir: number | null;
  gustMs: number | null;
  pressureHpa: number | null;
  precipitationMm: number | null;
  rainChancePct: number | null;
  freezingLevelM: number | null;
  sunriseLocal: string | null;
  sunsetLocal: string | null;
}

export interface WeatherDetails {
  model: ModelWeather | 'failed';
  metars: Metar[] | 'failed';
  taf: Taf | 'none' | 'failed';
}

const KT_PER_MS = 3600 / 1852;
const M_PER_SM = 1609.344;
const M_PER_FT = 0.3048;
const HPA_PER_INHG = 33.8639;
const M_PER_DEG_LAT = 111_195;

export const ktToMs = (kt: number): number => kt / KT_PER_MS;
export const msToKt = (ms: number): number => ms * KT_PER_MS;
export const metersToSm = (m: number): number => m / M_PER_SM;
export const metersToFt = (m: number): number => m / M_PER_FT;
export const hpaToInHg = (hpa: number): number => hpa / HPA_PER_INHG;
export const cToF = (c: number): number => c * 1.8 + 32;

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compassPoint = (deg: number): string => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

type Raw = Record<string, unknown>;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

const CEILING_COVERS = new Set(['BKN', 'OVC', 'OVX']);
const NO_CLOUD_COVERS = new Set(['CLR', 'SKC', 'CAVOK', 'NSC', 'NCD']);

function parseClouds(value: unknown): CloudLayer[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((layer: Raw) => ({ cover: str(layer?.cover) ?? '', baseFt: num(layer?.base) }))
    .filter((layer) => layer.cover !== '');
}

export function ceilingOf(
  clouds: CloudLayer[],
  { obscuredFt = null, skyCover = null }: { obscuredFt?: number | null; skyCover?: string | null } = {}
): CeilingFtAgl {
  const covering = clouds.filter((c) => CEILING_COVERS.has(c.cover));
  const bases = covering
    .map((c) => c.baseFt ?? (c.cover === 'OVX' ? obscuredFt : null))
    .filter((b): b is number => b !== null);
  if (bases.length > 0) return Math.min(...bases);
  if (covering.length > 0) return 'unreported';
  if (clouds.length > 0 || (skyCover !== null && NO_CLOUD_COVERS.has(skyCover))) return 'none';
  return 'unreported';
}

function parseWind(r: Raw): Pick<SkyWind, 'windDir' | 'windKt' | 'gustKt'> {
  return { windDir: r.wdir === 'VRB' ? 'VRB' : num(r.wdir), windKt: num(r.wspd), gustKt: num(r.wgst) };
}

function parseVisibility(v: unknown): string | null {
  return typeof v === 'number' ? String(v) : str(v);
}

const CATEGORIES = new Set(['VFR', 'MVFR', 'IFR', 'LIFR']);

function parseMetar(r: Raw, vehicle: LatLon): Metar | null {
  const station = str(r.icaoId);
  const raw = str(r.rawOb);
  const observedAt = num(r.obsTime);
  const lat = num(r.lat);
  const lon = num(r.lon);
  if (!station || !raw || observedAt === null || lat === null || lon === null) return null;
  const clouds = parseClouds(r.clouds);
  const category = str(r.fltCat);
  return {
    station,
    name: str(r.name) ?? station,
    observedAt,
    distanceM: haversineMeters(vehicle, { lat, lon }),
    bearingDeg: bearingDegrees(vehicle, { lat, lon }),
    category: category && CATEGORIES.has(category) ? (category as FlightCategory) : null,
    visibilitySm: parseVisibility(r.visib),
    ceiling: ceilingOf(clouds, { skyCover: str(r.cover) }),
    ...parseWind(r),
    weather: str(r.wxString),
    clouds,
    tempC: num(r.temp),
    dewpointC: num(r.dewp),
    altimeterHpa: num(r.altim),
    raw
  };
}

export function latestMetarsByDistance(payload: unknown, vehicle: LatLon): Metar[] {
  if (!Array.isArray(payload)) return [];
  const latest = new Map<string, Metar>();
  for (const record of payload) {
    const metar = parseMetar(record as Raw, vehicle);
    if (!metar) continue;
    const seen = latest.get(metar.station);
    if (!seen || seen.observedAt < metar.observedAt) latest.set(metar.station, metar);
  }
  return [...latest.values()].sort((a, b) => a.distanceM - b.distanceM);
}

function parsePeriod(r: Raw): TafPeriod | null {
  const from = num(r.timeFrom);
  const to = num(r.timeTo);
  if (from === null || to === null) return null;
  const clouds = parseClouds(r.clouds);
  return {
    from,
    to,
    change: str(r.fcstChange),
    probability: num(r.probability),
    visibilitySm: parseVisibility(r.visib),
    ceiling: ceilingOf(clouds, { obscuredFt: num(r.vertVis) }),
    ...parseWind(r),
    weather: str(r.wxString),
    clouds
  };
}

export function nearestCurrentTaf(payload: unknown, vehicle: LatLon, nowS: number): Taf | null {
  if (!Array.isArray(payload)) return null;
  let nearest: Taf | null = null;
  for (const r of payload as Raw[]) {
    const station = str(r.icaoId);
    const raw = str(r.rawTAF);
    const lat = num(r.lat);
    const lon = num(r.lon);
    if (!station || !raw || lat === null || lon === null) continue;
    const distanceM = haversineMeters(vehicle, { lat, lon });
    if (nearest && nearest.distanceM <= distanceM) continue;
    const periods = (Array.isArray(r.fcsts) ? r.fcsts : [])
      .map((p: Raw) => parsePeriod(p))
      .filter((p): p is TafPeriod => p !== null && p.to > nowS);
    if (periods.length === 0) continue;
    nearest = {
      station,
      name: str(r.name) ?? station,
      distanceM,
      bearingDeg: bearingDegrees(vehicle, { lat, lon }),
      raw,
      periods
    };
  }
  return nearest;
}

export function parseModel(payload: unknown): ModelWeather | null {
  const data = payload as { current?: Raw; daily?: Record<string, unknown[]> } | null;
  const c = data?.current;
  if (!c) return null;
  const clock = (v: unknown) => str(v)?.slice(11, 16) || null;
  return {
    tempC: num(c.temperature_2m),
    humidityPct: num(c.relative_humidity_2m),
    dewpointC: num(c.dew_point_2m),
    visibilityM: num(c.visibility),
    cloudPct: num(c.cloud_cover),
    cloudLowPct: num(c.cloud_cover_low),
    cloudMidPct: num(c.cloud_cover_mid),
    cloudHighPct: num(c.cloud_cover_high),
    windMs: num(c.wind_speed_10m),
    windDir: num(c.wind_direction_10m),
    gustMs: num(c.wind_gusts_10m),
    pressureHpa: num(c.pressure_msl),
    precipitationMm: num(c.precipitation),
    rainChancePct: num(c.precipitation_probability),
    freezingLevelM: num(c.freezing_level_height),
    sunriseLocal: clock(data?.daily?.sunrise?.[0]),
    sunsetLocal: clock(data?.daily?.sunset?.[0])
  };
}

export function latFirstBbox(center: LatLon, radiusM: number): string {
  const dLat = radiusM / M_PER_DEG_LAT;
  const dLon = Math.min(180, dLat / Math.max(Math.cos((center.lat * Math.PI) / 180), 0.01));
  return [
    Math.max(center.lat - dLat, -90),
    Math.max(center.lon - dLon, -180),
    Math.min(center.lat + dLat, 90),
    Math.min(center.lon + dLon, 180)
  ]
    .map((v) => v.toFixed(3))
    .join(',');
}

export function tafLines(raw: string): string[] {
  return raw.split(/\s+(?=FM\d{6}\b|BECMG\b|PROB\d{2}\b|(?<!PROB\d{2}\s)TEMPO\b)/);
}
