import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import { cached, etagJson } from '#lib/server/geocache.ts';
import {
  TFR_WFS_URL,
  parseTfrDetail,
  tfrLink,
  tfrListingsNear,
  tfrNotice,
  type Notam,
  type TfrDetail
} from '#lib/notams.ts';

// FAA temporary flight restrictions near the vehicle, straight from the FAA.
// The TFR geoserver lists every current area as a polygon, so notices filter on
// distance to their actual areas. Only the notices that pass get their detail
// file fetched, for each area's shape, floor, ceiling, and UTC window.

const TFR_TTL_MS = 5 * 60 * 1000;
// A detail file changes only when the FAA amends the notice.
const DETAIL_TTL_MS = 30 * 60 * 1000;
// Notices whose areas come within this distance of the vehicle. Wide enough to
// cover a VIP outer ring (30 NM) from just outside it.
const NEAR_M = 100_000;

async function fetchWfs(): Promise<unknown> {
  const res = await fetch(TFR_WFS_URL, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000)
  });
  if (!res.ok) throw new Error(`TFR geoserver responded ${res.status}`);
  return res.json();
}

async function fetchDetail(id: string): Promise<TfrDetail> {
  const res = await fetch(tfrLink(id), { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`TFR detail ${id} responded ${res.status}`);
  return parseTfrDetail(await res.text());
}

export const GET: RequestHandler = async ({ url, request }) => {
  const lat = parseFloat(url.searchParams.get('lat') ?? '');
  const lon = parseFloat(url.searchParams.get('lon') ?? '');
  if (isNaN(lat) || isNaN(lon)) {
    return json({ notams: [] as Notam[] });
  }

  let wfs: unknown;
  try {
    wfs = await cached('notam-tfr-wfs', TFR_TTL_MS, fetchWfs);
  } catch (error) {
    console.error('TFR geoserver fetch failed:', error);
    return json({ notams: [] as Notam[], error: (error as Error).message });
  }

  const listings = tfrListingsNear(wfs, { lat, lon }, NEAR_M);
  const notices = await Promise.all(
    listings.map(async (listing) => {
      let detail: TfrDetail | undefined;
      try {
        detail = await cached(`notam-tfr-detail-${listing.id}`, DETAIL_TTL_MS, () => fetchDetail(listing.id));
      } catch (error) {
        // The geoserver polygon still marks the area; only its altitudes are missing.
        console.error(`TFR detail ${listing.id} fetch failed:`, error);
      }
      return tfrNotice(listing, detail);
    })
  );
  return etagJson(request, { notams: notices.filter((n): n is Notam => n !== null) });
};
