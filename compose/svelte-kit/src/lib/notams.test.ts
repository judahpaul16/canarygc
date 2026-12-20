import { describe, expect, it } from 'vitest';
import {
  notamDetailLine,
  parseTfrDetail,
  tfrLink,
  tfrListingsNear,
  tfrNotice,
  tfrRings,
  unseenNotams,
  type Notam
} from './notams';

function notam(id: string, extra: Partial<Notam> = {}): Notam {
  return { id, type: 'HAZARDS', description: `${id} area`, link: tfrLink(id), ...extra };
}

function square(lon: number, lat: number, half: number): [number, number][] {
  return [
    [lon - half, lat - half],
    [lon + half, lat - half],
    [lon + half, lat + half],
    [lon - half, lat + half],
    [lon - half, lat - half]
  ];
}

// Geoserver features in the TFR:V_TFR_LOC shape: a VIP notice with an inner
// and an outer area near Atlanta (both under one key, as the FAA publishes
// them), and a hazard notice far away in Utah.
function feature(key: string, title: string, legal: string, ring: [number, number][]) {
  return {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [ring] },
    properties: { NOTAM_KEY: key, TITLE: title, LEGAL: legal, CNS_LOCATION_ID: 'ZTL' }
  };
}

const WFS = {
  type: 'FeatureCollection',
  features: [
    feature('6/2194-1-FDC-F', 'ATLANTA, GA, Monday, December 14, 2026', 'VIP', square(-84.39, 33.75, 0.1)),
    feature('6/2194-1-FDC-F', 'ATLANTA, GA, Monday, December 14, 2026', 'VIP', square(-84.39, 33.75, 0.5)),
    feature('6/2789-1-FDC-F', 'HANKSVILLE, UT', 'HAZARDS', square(-110.7, 38.4, 0.05))
  ]
};

function vertex(lat: string, lon: string): string {
  return `<Avx><geoLat>${lat}</geoLat><geoLong>${lon}</geoLong></Avx>`;
}

// An XNOTAM detail file trimmed to the fields read: an inner area drawn as a
// 3 NM circle from surface to 17,999 ft MSL, and an outer polygon whose
// ceiling is given as flight level 180.
const DETAIL = `<XNOTAM-Update><Group><Add><Not>
  <dateEffective>2026-12-14T20:30:00</dateEffective>
  <dateExpire>2026-12-15T03:45:00</dateExpire>
  <TfrNot>
    <TFRAreaGroup>
      <aseTFRArea><txtName>INNER</txtName>
        <codeDistVerUpper>ALT</codeDistVerUpper><valDistVerUpper>17999</valDistVerUpper><uomDistVerUpper>FT</uomDistVerUpper>
        <codeDistVerLower>HEI</codeDistVerLower><valDistVerLower>0</valDistVerLower><uomDistVerLower>FT</uomDistVerLower>
      </aseTFRArea>
      <abdCircle>${vertex('33.7500N', '084.3900W')}<valRadiusArc>3</valRadiusArc><uomRadiusArc>NM</uomRadiusArc></abdCircle>
    </TFRAreaGroup>
    <TFRAreaGroup>
      <aseTFRArea><txtName>OUTER</txtName>
        <codeDistVerUpper>STD</codeDistVerUpper><valDistVerUpper>180</valDistVerUpper><uomDistVerUpper>FL</uomDistVerUpper>
        <codeDistVerLower>HEI</codeDistVerLower><valDistVerLower>0</valDistVerLower><uomDistVerLower>FT</uomDistVerLower>
      </aseTFRArea>
      <abdMergedArea>${vertex('33.2500N', '084.8900W')}${vertex('33.2500N', '083.8900W')}${vertex('34.2500N', '083.8900W')}${vertex('34.2500N', '084.8900W')}</abdMergedArea>
    </TFRAreaGroup>
  </TfrNot>
</Not></Add></Group></XNOTAM-Update>`;

const NOW = Date.parse('2026-12-14T21:00:00Z');

describe('tfrLink', () => {
  it('builds the FAA detail URL with the slash escaped', () => {
    expect(tfrLink('6/8212')).toBe('https://tfr.faa.gov/download/detail_6_8212.xml');
  });
});

describe('tfrListingsNear', () => {
  it('groups every polygon published under one NOTAM id', () => {
    const [l, ...rest] = tfrListingsNear(WFS, { lat: 33.75, lon: -84.39 }, 1000);
    expect(rest).toEqual([]);
    expect(l.id).toBe('6/2194');
    expect(l.type).toBe('VIP');
    expect(l.facility).toBe('ZTL');
    expect(l.rings).toHaveLength(2);
  });

  it('keeps a notice whose area lies within the radius but not under the vehicle', () => {
    // About 33 km west of the outer area's edge.
    expect(tfrListingsNear(WFS, { lat: 33.75, lon: -85.25 }, 50_000).map((l) => l.id)).toEqual(['6/2194']);
    expect(tfrListingsNear(WFS, { lat: 33.75, lon: -85.25 }, 20_000)).toEqual([]);
  });

  it('returns nothing from a malformed document', () => {
    expect(tfrListingsNear(null, { lat: 0, lon: 0 }, 1000)).toEqual([]);
    expect(tfrListingsNear({ features: [{}] }, { lat: 0, lon: 0 }, 1000)).toEqual([]);
  });
});

describe('parseTfrDetail', () => {
  it('reads each area with its own shape, floor, and ceiling', () => {
    const d = parseTfrDetail(DETAIL);
    expect(d.effective).toBe('2026-12-14T20:30:00Z');
    expect(d.expires).toBe('2026-12-15T03:45:00Z');
    expect(d.areas).toHaveLength(2);
    const [inner, outer] = d.areas;
    expect(inner.ceilingFt).toBe(17999);
    expect(inner.ceilingRef).toBe('MSL');
    expect(inner.floorFt).toBe(0);
    expect(inner.floorRef).toBe('AGL');
    // Flight level 180 is 18,000 ft.
    expect(outer.ceilingFt).toBe(18000);
    expect(outer.rings[0]).toHaveLength(4);
  });

  it('draws a center and radius out as a circle', () => {
    const ring = parseTfrDetail(DETAIL).areas[0].rings[0];
    expect(ring.length).toBe(73);
    // 3 NM north of the center is about 0.05 degrees of latitude.
    const north = Math.max(...ring.map(([, lat]) => lat));
    expect(north - 33.75).toBeCloseTo((3 * 1852) / 111_195, 3);
  });

  it('returns no areas from a document without any', () => {
    expect(parseTfrDetail('<XNOTAM-Update/>').areas).toEqual([]);
  });
});

describe('tfrNotice', () => {
  const [listing] = tfrListingsNear(WFS, { lat: 33.75, lon: -84.39 }, 1000);

  it('takes the areas, ceiling, and window from the detail file', () => {
    const n = tfrNotice(listing, parseTfrDetail(DETAIL), NOW)!;
    expect(n.id).toBe('6/2194');
    expect(n.type).toBe('VIP');
    expect(n.facility).toBe('ZTL');
    expect(n.ceiling).toBe('18000 ft MSL');
    expect(n.ceilingM).toBeCloseTo(5486.4, 1);
    expect(n.floor).toBeUndefined();
    expect(n.effective).toBe('Dec 14 20:30 to Dec 15 03:45 UTC');
    expect(n.areas?.map((a) => Math.round(a.ceilingM ?? 0))).toEqual([5486, 5486]);
    expect(n.areas?.[0].boundary).toHaveLength(73);
  });

  it('keeps the geoserver polygons, without altitudes, when the detail file did not load', () => {
    const n = tfrNotice(listing, undefined, NOW)!;
    expect(n.areas).toHaveLength(2);
    expect(n.ceiling).toBeUndefined();
    expect(n.effective).toBeUndefined();
    // The largest area is the one the show-on-map action frames.
    expect(n.boundary).toEqual(square(-84.39, 33.75, 0.5));
  });

  it('reads a non-surface floor', () => {
    const detail = parseTfrDetail(
      DETAIL.replaceAll('<valDistVerLower>0</valDistVerLower>', '<valDistVerLower>1000</valDistVerLower>')
    );
    expect(tfrNotice(listing, detail, NOW)!.floor).toBe('1000 ft AGL');
  });

  it('drops an expired notice', () => {
    expect(tfrNotice(listing, parseTfrDetail(DETAIL), Date.parse('2026-12-15T04:00:00Z'))).toBeNull();
  });
});

describe('tfrRings', () => {
  it('lists every area, or the single boundary of a notice without areas', () => {
    const [listing] = tfrListingsNear(WFS, { lat: 33.75, lon: -84.39 }, 1000);
    const n = tfrNotice(listing, parseTfrDetail(DETAIL), NOW)!;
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
