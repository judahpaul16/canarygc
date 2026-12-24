import { describe, expect, it } from 'vitest';
import {
  ceilingOf,
  compassPoint,
  latFirstBbox,
  latestMetarsByDistance,
  metersToSm,
  nearestCurrentTaf,
  parseModel,
  tafLines
} from './weather';

const vehicle = { lat: 33.79, lon: -84.37 };

const paulding = {
  icaoId: 'KPUJ', obsTime: 1798125300, temp: 3, dewp: 0, wdir: 310, wspd: 12, wgst: 19, visib: '10+',
  altim: 1014.6, lat: 33.9085, lon: -84.9369, name: 'Dallas/Paulding Cnty, GA, US', cover: 'OVC', fltCat: 'MVFR',
  rawOb: 'METAR KPUJ 241515Z AUTO 31012G19KT 10SM BKN018 OVC050 03/00 A2996 RMK AO2 PRESRR',
  clouds: [{ cover: 'BKN', base: 1800 }, { cover: 'OVC', base: 5000 }]
};
const dobbins = {
  icaoId: 'KMGE', obsTime: 1798125600, temp: 5, dewp: 0, wdir: 280, wspd: 12, visib: '10+', altim: 1013.6,
  wxString: '-RA', lat: 33.9189, lon: -84.5267, name: 'Marietta/Dobbins AFB, GA, US', cover: 'CLR', clouds: [],
  fltCat: 'VFR', rawOb: 'SPECI KMGE 241520Z AUTO 28012KT 10SM -RA CLR 05/00 A2993'
};

describe('latestMetarsByDistance', () => {
  it('sorts stations by distance and takes the ceiling from the lowest broken layer', () => {
    const metars = latestMetarsByDistance([paulding, dobbins], vehicle);
    expect(metars.map((x) => x.station)).toEqual(['KMGE', 'KPUJ']);
    expect(metars[1]).toMatchObject({ ceiling: 1800, visibilitySm: '10+', category: 'MVFR', gustKt: 19 });
    expect(metars[0]).toMatchObject({ ceiling: 'none', weather: '-RA', gustKt: null });
  });

  it('keeps only the latest report of a station', () => {
    const older = { ...dobbins, obsTime: dobbins.obsTime - 3600, visib: 2 };
    expect(latestMetarsByDistance([older, dobbins, older], vehicle).map((x) => x.visibilitySm)).toEqual(['10+']);
  });

  it('reports sky and visibility as unknown when the record omits them', () => {
    const { clouds: _c, cover: _v, visib: _s, fltCat: _f, ...bare } = dobbins;
    expect(latestMetarsByDistance([bare], vehicle)[0]).toMatchObject({
      ceiling: 'unreported', visibilitySm: null, category: null, clouds: []
    });
  });

  it('uses the obscured layer base, not the METAR vertVis the feed sends in hundreds of feet', () => {
    const fog = { ...dobbins, cover: 'OVX', vertVis: 2, visib: 0.25, clouds: [{ cover: 'OVX', base: 200 }] };
    expect(latestMetarsByDistance([fog], vehicle)[0]).toMatchObject({ ceiling: 200, visibilitySm: '0.25' });
  });

  it('accepts variable wind and drops records without a position', () => {
    expect(latestMetarsByDistance([{ ...dobbins, wdir: 'VRB' }], vehicle)[0].windDir).toBe('VRB');
    expect(latestMetarsByDistance([{ ...dobbins, lat: undefined }], vehicle)).toEqual([]);
    expect(latestMetarsByDistance({ status: 'error' }, vehicle)).toEqual([]);
  });
});

describe('ceilingOf', () => {
  it('has no ceiling under few and scattered layers', () => {
    expect(ceilingOf([{ cover: 'FEW', baseFt: 900 }, { cover: 'SCT', baseFt: 2500 }])).toBe('none');
  });

  it('does not claim a clear sky when a covering layer has no base', () => {
    expect(ceilingOf([{ cover: 'FEW', baseFt: 900 }, { cover: 'BKN', baseFt: null }])).toBe('unreported');
  });
});

describe('nearestCurrentTaf', () => {
  const ended = {
    timeFrom: 1000, timeTo: 2000, fcstChange: null, probability: null, wdir: 290, wspd: 10, wgst: 20,
    visib: '6+', vertVis: null, wxString: null, clouds: [{ cover: 'BKN', base: 2000 }]
  };
  const obscured = { ...ended, timeFrom: 2000, timeTo: 3000, vertVis: 800, clouds: [{ cover: 'OVX', base: null }] };
  const atlanta = { icaoId: 'KATL', rawTAF: 'TAF KATL', lat: 33.63, lon: -84.44, name: 'Atlanta', fcsts: [ended, obscured] };

  it('takes the nearest station and drops periods that ended', () => {
    const far = { ...atlanta, icaoId: 'KCHA', lat: 35.03, lon: -85.2 };
    const taf = nearestCurrentTaf([far, atlanta], vehicle, 2500);
    expect(taf?.station).toBe('KATL');
    expect(taf?.periods).toHaveLength(1);
    expect(taf?.periods[0].ceiling).toBe(800);
  });

  it('is null when every forecast has expired', () => {
    expect(nearestCurrentTaf([atlanta], vehicle, 5000)).toBeNull();
  });
});

describe('helpers', () => {
  it('builds a lat-first box with three decimals, clamped to the globe', () => {
    expect(latFirstBbox({ lat: 0, lon: 0 }, 111_195)).toBe('-1.000,-1.000,1.000,1.000');
    const polar = latFirstBbox({ lat: 89.9, lon: 179 }, 80_000).split(',').map(Number);
    expect(polar).toEqual([89.181, expect.any(Number), 90, 180]);
  });

  it('converts meters to statute miles and names compass points', () => {
    expect(metersToSm(16093.44)).toBeCloseTo(10, 6);
    expect([0, 22, 23, 180, 359].map(compassPoint)).toEqual(['N', 'N', 'NE', 'S', 'N']);
  });

  it('breaks a TAF before each group and keeps PROB30 TEMPO together', () => {
    const raw = 'TAF KACV 241140Z 2412/2512 15013KT P6SM FM241600 16020KT PROB30 TEMPO 2423/2501 2SM TEMPO 2501/2502 1SM';
    expect(tafLines(raw)).toEqual([
      'TAF KACV 241140Z 2412/2512 15013KT P6SM',
      'FM241600 16020KT',
      'PROB30 TEMPO 2423/2501 2SM',
      'TEMPO 2501/2502 1SM'
    ]);
  });

  it('reads model conditions and local sun times', () => {
    const model = parseModel({
      current: { temperature_2m: 4.3, visibility: 20400, precipitation_probability: 4 },
      daily: { sunrise: ['2026-12-24T07:39'], sunset: ['2026-12-24T17:34'] }
    });
    expect(model).toMatchObject({
      tempC: 4.3, visibilityM: 20400, rainChancePct: 4, gustMs: null, sunriseLocal: '07:39', sunsetLocal: '17:34'
    });
    expect(parseModel({ error: true })).toBeNull();
  });
});
