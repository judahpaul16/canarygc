import { describe, expect, it } from 'vitest';
import { attributionFor, isVectorStyle, nativeMaxZoom, resolveTiles, TILE_PRESETS } from './tiles';

const ESRI_DARK = TILE_PRESETS.dark.find((p) => p.label === 'Esri Dark Gray')!.url;
const CARTO_DARK = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
const allPresets = Object.values(TILE_PRESETS).flat();

describe('keyless basemaps', () => {
  it('offers no source that needs a key', () => {
    const urls = [...allPresets.map((p) => p.url), ...Object.values(resolveTiles())];
    expect(urls.filter((u) => /cartocdn|maptiler/.test(u))).toEqual([]);
  });

  it('replaces a saved CARTO URL without a key and keeps one with a key', () => {
    expect(resolveTiles({ darkUrl: CARTO_DARK }).dark).toBe(resolveTiles().dark);
    const keyed = `${CARTO_DARK}?key=abc`;
    expect(resolveTiles({ darkUrl: keyed }).dark).toBe(keyed);
  });

  it('keeps any other saved override', () => {
    expect(resolveTiles({ darkUrl: ESRI_DARK }).dark).toBe(ESRI_DARK);
  });

  it('credits every preset', () => {
    expect(allPresets.filter((p) => !attributionFor(p.url)).map((p) => p.label)).toEqual([]);
  });
});

describe('nativeMaxZoom', () => {
  it('stops the Esri canvas maps at 16, where their tiles end', () => {
    expect(nativeMaxZoom(ESRI_DARK)).toBe(16);
    expect(nativeMaxZoom(TILE_PRESETS.light.find((p) => p.label === 'Esri Light Gray')!.url)).toBe(16);
    expect(nativeMaxZoom(TILE_PRESETS.light.find((p) => p.label === 'Esri Streets')!.url)).toBe(19);
  });
});

describe('default dark basemap', () => {
  it('is OpenFreeMap Dark with or without a MapTiler key', () => {
    expect(resolveTiles().dark).toBe('https://tiles.openfreemap.org/styles/dark');
    expect(resolveTiles({ maptilerKey: 'abc' }).dark).toBe('https://tiles.openfreemap.org/styles/dark');
    expect(resolveTiles({ maptilerKey: 'abc', darkUrl: ESRI_DARK }).dark).toBe(ESRI_DARK);
  });
});

describe('isVectorStyle', () => {
  it('tells style documents from tile templates', () => {
    expect(isVectorStyle(resolveTiles().dark)).toBe(true);
    expect(isVectorStyle(resolveTiles().light)).toBe(false);
  });
});
