import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import { cached } from '#lib/server/geocache.ts';
import { placeFromPhoton, type Place } from '#lib/geocode.ts';

const PHOTON_URL = 'https://photon.komoot.io/api/';
const GEOCODE_TTL_MS = 24 * 60 * 60 * 1000;
const GEOCODE_TIMEOUT_MS = 8_000;
const RESULT_LIMIT = 5;
const MAX_QUERY_LENGTH = 200;
const SUPPORTED_LANGS = new Set(['en', 'de', 'fr']);

export const GET: RequestHandler = async ({ url }) => {
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, MAX_QUERY_LENGTH);
  if (q.length < 2) return json({ places: [] });
  const lat = Number(url.searchParams.get('lat'));
  const lon = Number(url.searchParams.get('lon'));
  const requested = (url.searchParams.get('lang') ?? '').slice(0, 2).toLowerCase();
  const lang = SUPPORTED_LANGS.has(requested) ? requested : 'default';
  const biased = Number.isFinite(lat) && Number.isFinite(lon) && url.searchParams.has('lat');

  const params = new URLSearchParams({ q, limit: String(RESULT_LIMIT), lang });
  if (biased) {
    params.set('lat', lat.toFixed(2));
    params.set('lon', lon.toFixed(2));
  }
  const key = `geocode:${params.toString()}`;
  try {
    const places = await cached<Place[]>(key, GEOCODE_TTL_MS, async () => {
      const res = await fetch(`${PHOTON_URL}?${params}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'CanaryGC Ground Control Station' },
        signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS)
      });
      if (!res.ok) throw new Error(`photon ${res.status}`);
      const body = (await res.json()) as { features?: unknown[] };
      return (body.features ?? [])
        .map((f) => placeFromPhoton(f as Parameters<typeof placeFromPhoton>[0]))
        .filter((p): p is Place => p !== null);
    });
    return json({ places });
  } catch {
    return json({ places: [], error: 'lookup failed' }, { status: 502 });
  }
};
