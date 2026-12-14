import { describe, expect, it } from 'vitest';
import {
  notamDetailLine,
  tfrLink,
  tfrNoticesNear,
  tfrRings,
  unseenNotams,
  type Notam
} from './notams';

function notam(id: string, extra: Partial<Notam> = {}): Notam {
  return { id, type: 'HAZARDS', description: `${id} area`, link: tfrLink(id), ...extra };
}

// Two features in the faa-tfr-geojson shape: a VIP notice with an inner and
// an outer area near Atlanta, and a hazard notice far away in Utah.
function square(lon: number, lat: number, half: number): [number, number][] {
  return [
    [lon - half, lat - half],
    [lon + half, lat - half],
    [lon + half, lat + half],
    [lon - half, lat + half],
    [lon - half, lat - half]
  ];
}

function feature(props: Record<string, unknown>, ring: [number, number][]) {
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: props };
}

const VIP = {
  notam_id: '6/2194',
  type: 'VIP',
  description: 'ATLANTA, GA, Monday, December 14, 2026 through Tuesday, December 15, 2026',
  facility: 'ZTL',
  floor_ft: 0,
  floor_ref: 'AGL',
  ceiling_ft: 17999,
  ceiling_ref: 'MSL',
  effective_utc: '2026-12-14T20:30:00Z',
  expires_utc: '2026-12-15T03:45:00Z'
};

const FEED = {
  type: 'FeatureCollection',
  features: [
    feature(VIP, square(-84.39, 33.75, 0.1)),
    feature({ ...VIP, ceiling_ft: 17999 }, square(-84.39, 33.75, 0.5)),
    feature(
      {
        notam_id: '6/2789',
        type: 'HAZARDS',
        description: 'HANKSVILLE, UT',
        floor_ft: 1000,
        floor_ref: 'AGL',
        ceiling_ft: 3000,
        ceiling_ref: 'AGL',
        effective_utc: null,
        expires_utc: null
      },
      square(-110.7, 38.4, 0.05)
    )
  ]
};

const NOW = Date.parse('2026-12-14T21:00:00Z');

describe('tfrLink', () => {
  it('builds the FAA detail URL with the slash escaped', () => {
    expect(tfrLink('6/8212')).toBe('https://tfr.faa.gov/download/detail_6_8212.xml');
  });
});

describe('tfrNoticesNear', () => {
  it('groups every area of a notice and reads its window, ceiling, and center', () => {
    const [n, ...rest] = tfrNoticesNear(FEED, { lat: 33.75, lon: -84.39 }, 1000, NOW);
    expect(rest).toEqual([]);
    expect(n.id).toBe('6/2194');
    expect(n.type).toBe('VIP');
    expect(n.facility).toBe('ZTL');
    expect(n.ceiling).toBe('17999 ft MSL');
    expect(n.ceilingM).toBeCloseTo(5486.1, 1);
    expect(n.floor).toBeUndefined();
    expect(n.effective).toBe('Dec 14 20:30 to Dec 15 03:45 UTC');
    expect(n.link).toBe(tfrLink('6/2194'));
    expect(n.areas).toHaveLength(2);
    // The largest area is the one the show-on-map action frames.
    expect(n.boundary).toEqual(square(-84.39, 33.75, 0.5));
  });

  it('keeps a notice whose area lies within the radius but not under the vehicle', () => {
    // About 33 km west of the outer area's edge.
    const near = tfrNoticesNear(FEED, { lat: 33.75, lon: -85.25 }, 50_000, NOW);
    expect(near.map((n) => n.id)).toEqual(['6/2194']);
    expect(tfrNoticesNear(FEED, { lat: 33.75, lon: -85.25 }, 20_000, NOW)).toEqual([]);
  });

  it('reads a non-surface floor', () => {
    const [n] = tfrNoticesNear(FEED, { lat: 38.4, lon: -110.7 }, 1000, NOW);
    expect(n.id).toBe('6/2789');
    expect(n.floor).toBe('1000 ft AGL');
    expect(n.ceiling).toBe('3000 ft AGL');
    expect(n.effective).toBeUndefined();
  });

  it('drops expired notices', () => {
    const later = Date.parse('2026-12-15T04:00:00Z');
    expect(tfrNoticesNear(FEED, { lat: 33.75, lon: -84.39 }, 1000, later)).toEqual([]);
  });

  it('returns nothing from a malformed document', () => {
    expect(tfrNoticesNear(null, { lat: 0, lon: 0 }, 1000, NOW)).toEqual([]);
    expect(tfrNoticesNear({ features: [{}] }, { lat: 0, lon: 0 }, 1000, NOW)).toEqual([]);
  });
});

describe('tfrRings', () => {
  it('lists every area, or the single boundary of a notice without areas', () => {
    const [n] = tfrNoticesNear(FEED, { lat: 33.75, lon: -84.39 }, 1000, NOW);
    expect(tfrRings(n)).toHaveLength(2);
    expect(tfrRings({ id: '6/1', type: 'TFR', description: '', link: '', boundary: square(0, 0, 1) })).toHaveLength(1);
    expect(tfrRings({ id: '6/1', type: 'TFR', description: '', link: '' })).toEqual([]);
  });
});

describe('notamDetailLine', () => {
  it('joins the present detail fields', () => {
    expect(
      notamDetailLine(notam('6/1', { ceiling: '400 ft AGL', facility: 'ZTL' }))
    ).toBe('Up to 400 ft AGL · ZTL Center');
  });

  it('is empty when no detail is available', () => {
    expect(notamDetailLine(notam('6/1'))).toBe('');
  });

  it('shows a floor-to-ceiling range when both bounds are present', () => {
    expect(
      notamDetailLine(notam('6/1', { floor: '1,000 ft AGL', ceiling: '3,000 ft AGL' }))
    ).toBe('1,000 ft AGL to 3,000 ft AGL');
  });
});

describe('unseenNotams', () => {
  it('drops the notices the operator already dismissed', () => {
    const items = [notam('6/1'), notam('6/2'), notam('6/3')];
    const dismissed = new Set(['6/2']);
    expect(unseenNotams(items, dismissed).map((n) => n.id)).toEqual(['6/1', '6/3']);
  });

  it('keeps every notice when nothing is dismissed', () => {
    const items = [notam('6/1'), notam('6/2')];
    expect(unseenNotams(items, new Set()).length).toBe(2);
  });

  it('returns empty when every notice is dismissed', () => {
    const items = [notam('6/1'), notam('6/2')];
    expect(unseenNotams(items, new Set(['6/1', '6/2']))).toEqual([]);
  });
});
