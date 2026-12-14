import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import { cached, etagJson } from '$lib/server/geocache';
import { TFR_FEED_URL, tfrNoticesNear, type Notam } from '$lib/notams';

// FAA temporary flight restrictions near the vehicle. One keyless GeoJSON file
// carries every current TFR with each area's polygon, floor, ceiling, and UTC
// window, so the notices filter on distance to the actual areas rather than
// on the vehicle's state, with no geocoder call and no per-notice detail fetch.

const TFR_TTL_MS = 5 * 60 * 1000;
// Notices whose areas come within this distance of the vehicle. Wide enough to
// cover a VIP outer ring (30 NM) from just outside it.
const NEAR_M = 100_000;

async function fetchTfrFeed(): Promise<unknown> {
  const res = await fetch(TFR_FEED_URL, {
    headers: { Accept: 'application/geo+json, application/json' },
    signal: AbortSignal.timeout(15_000)
  });
  if (!res.ok) throw new Error(`TFR feed responded ${res.status}`);
  return res.json();
}

export const GET: RequestHandler = async ({ url, request }) => {
  const lat = parseFloat(url.searchParams.get('lat') ?? '');
  const lon = parseFloat(url.searchParams.get('lon') ?? '');
  if (isNaN(lat) || isNaN(lon)) {
    return json({ notams: [] as Notam[] });
  }

  let feed: unknown;
  try {
    feed = await cached('notam-tfr-feed', TFR_TTL_MS, fetchTfrFeed);
  } catch (error) {
    console.error('TFR feed fetch failed:', error);
    return json({ notams: [] as Notam[], error: (error as Error).message });
  }

  return etagJson(request, { notams: tfrNoticesNear(feed, { lat, lon }, NEAR_M) });
};
