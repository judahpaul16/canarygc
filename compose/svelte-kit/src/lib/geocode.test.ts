import { describe, expect, it } from 'vitest';
import { focusRing, parseCoordinates, placeFromPhoton } from './geocode';

describe('parseCoordinates', () => {
	it('reads decimal lat, lon with a comma or a space', () => {
		expect(parseCoordinates('33.789048, -84.371886')).toEqual({ lat: 33.789048, lon: -84.371886 });
		expect(parseCoordinates(' 33.78 -84.37 ')).toEqual({ lat: 33.78, lon: -84.37 });
	});

	it('reads degrees, minutes, seconds in either order', () => {
		const a = parseCoordinates(`33°47'20.6"N 84°22'18.8"W`)!;
		expect(a.lat).toBeCloseTo(33.78906, 4);
		expect(a.lon).toBeCloseTo(-84.37189, 4);
		const b = parseCoordinates(`84°22'18.8"W, 33°47'20.6"N`)!;
		expect(b.lat).toBeCloseTo(33.78906, 4);
		expect(b.lon).toBeCloseTo(-84.37189, 4);
	});

	it('leaves addresses and out-of-range numbers to the geocoder', () => {
		expect(parseCoordinates('1320 Monroe Drive NE, Atlanta')).toBeNull();
		expect(parseCoordinates('95, 10')).toBeNull();
		expect(parseCoordinates(`33°N 34°N`)).toBeNull();
	});
});

describe('placeFromPhoton', () => {
	it('labels a feature and keeps its lon, lat order and extent', () => {
		const place = placeFromPhoton({
			geometry: { coordinates: [-84.3718862, 33.7890478] },
			properties: {
				name: 'Piedmont Park',
				housenumber: '1320',
				street: 'Monroe Drive NE',
				city: 'Atlanta',
				state: 'Georgia',
				country: 'United States',
				extent: [-84.3788985, 33.7962307, -84.3677601, 33.7818636]
			}
		})!;
		expect(place.lat).toBe(33.7890478);
		expect(place.lon).toBe(-84.3718862);
		expect(place.label).toBe('Piedmont Park, 1320 Monroe Drive NE, Atlanta, Georgia, United States');
		expect(focusRing(place)[0]).toEqual([-84.3788985, 33.7962307]);
	});

	it('frames a point without an extent in a small box around it', () => {
		const ring = focusRing({ lat: 10, lon: 20 });
		expect(ring).toHaveLength(4);
		expect(ring[0][0]).toBeLessThan(20);
		expect(ring[2][0]).toBeGreaterThan(20);
	});
});
