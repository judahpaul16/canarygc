import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import type { LatLon } from '#lib/geo.ts';
import { cached, etagJson } from '#lib/server/geocache.ts';
import {
  latFirstBbox,
  latestMetarsByDistance,
  nearestCurrentTaf,
  parseModel,
  type Metar,
  type ModelWeather,
  type Taf,
  type WeatherDetails
} from '#lib/weather.ts';

const AWC_URL = 'https://aviationweather.gov/api/data';
const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';

const UPSTREAM_TTL_MS = 5 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 10_000;
const AWC_TIMEOUT_MS = 20_000;
const AWC_SECOND_REQUEST_AFTER_MS = 2_000;
const NEAR_THEN_WIDE_RADII_M = [80_000, 250_000];
const MAX_METARS = 5;
const HTTP_NO_CONTENT = 204;

const MODEL_CURRENT = [
  'temperature_2m',
  'relative_humidity_2m',
  'dew_point_2m',
  'visibility',
  'cloud_cover',
  'cloud_cover_low',
  'cloud_cover_mid',
  'cloud_cover_high',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
  'pressure_msl',
  'precipitation',
  'precipitation_probability',
  'freezing_level_height'
].join(',');

async function firstAnswer<T>(request: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const second = new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => request().then(resolve, reject), AWC_SECOND_REQUEST_AFTER_MS);
  });
  try {
    return await Promise.any([request(), second]);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchStations(product: 'metar' | 'taf', bbox: string): Promise<unknown> {
  const res = await fetch(`${AWC_URL}/${product}?bbox=${bbox}&format=json`, {
    headers: { Accept: 'application/json', 'User-Agent': 'ground-control-station/1.0' },
    signal: AbortSignal.timeout(AWC_TIMEOUT_MS)
  });
  if (res.status === HTTP_NO_CONTENT) return [];
  if (!res.ok) throw new Error(`Aviation Weather ${product} responded ${res.status}`);
  return res.json();
}

const roundToTenth = (deg: number) => Math.round(deg * 10) / 10;

async function searchStations<T>(
  product: 'metar' | 'taf',
  vehicle: LatLon,
  pick: (payload: unknown) => T | null
): Promise<T | null> {
  const cacheableCenter = { lat: roundToTenth(vehicle.lat), lon: roundToTenth(vehicle.lon) };
  for (const radius of NEAR_THEN_WIDE_RADII_M) {
    const bbox = latFirstBbox(cacheableCenter, radius);
    const load = () => firstAnswer(() => fetchStations(product, bbox));
    const found = pick(await cached(`awc-${product}:${bbox}`, UPSTREAM_TTL_MS, load));
    if (found) return found;
  }
  return null;
}

async function metarsNear(vehicle: LatLon): Promise<Metar[]> {
  const found = await searchStations('metar', vehicle, (payload) => {
    const metars = latestMetarsByDistance(payload, vehicle);
    return metars.length > 0 ? metars : null;
  });
  return (found ?? []).slice(0, MAX_METARS);
}

async function tafNear(vehicle: LatLon): Promise<Taf | 'none'> {
  const nowS = Date.now() / 1000;
  return (await searchStations('taf', vehicle, (payload) => nearestCurrentTaf(payload, vehicle, nowS))) ?? 'none';
}

async function modelAt(vehicle: LatLon): Promise<ModelWeather> {
  const params = new URLSearchParams({
    latitude: vehicle.lat.toFixed(2),
    longitude: vehicle.lon.toFixed(2),
    current: MODEL_CURRENT,
    daily: 'sunrise,sunset',
    forecast_days: '1',
    timezone: 'auto',
    wind_speed_unit: 'ms'
  });
  const payload = await cached(`open-meteo:${params}`, UPSTREAM_TTL_MS, async () => {
    const res = await fetch(`${OPEN_METEO_URL}?${params}`, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Open-Meteo responded ${res.status}`);
    return res.json();
  });
  const model = parseModel(payload);
  if (!model) throw new Error('Open-Meteo sent no current conditions');
  return model;
}

async function orFailed<T>(source: string, work: Promise<T>): Promise<T | 'failed'> {
  try {
    return await work;
  } catch (error) {
    console.error(`${source} fetch failed:`, error);
    return 'failed';
  }
}

export const GET: RequestHandler = async ({ url, request }) => {
  const lat = parseFloat(url.searchParams.get('lat') ?? '');
  const lon = parseFloat(url.searchParams.get('lon') ?? '');
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) {
    return json({ message: 'lat and lon are required' }, { status: 400 });
  }
  const vehicle = { lat, lon };
  const [model, metars, taf] = await Promise.all([
    orFailed('Open-Meteo', modelAt(vehicle)),
    orFailed('METAR', metarsNear(vehicle)),
    orFailed('TAF', tafNear(vehicle))
  ]);
  return etagJson(request, { model, metars, taf } satisfies WeatherDetails);
};
