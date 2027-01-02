import { describe, expect, it } from 'vitest';
import { missionLegs, missionProgressPercent } from './mission-progress';

describe('mission progress', () => {
	it('reads 0%, not -100%, while the vehicle flies a mission the planner never loaded', () => {
		expect(missionProgressPercent(2, missionLegs(null, -1), 0)).toBe(0);
	});

	it('counts legs from the mission the vehicle reports, home excluded', () => {
		expect(missionLegs(3, -1)).toBe(2);
		expect(missionProgressPercent(2, missionLegs(3, -1), 0.5)).toBe(75);
	});

	it('falls back to the loaded plan when the vehicle reports no total', () => {
		expect(missionLegs(null, 4)).toBe(4);
		expect(missionLegs(0, 4)).toBe(4);
	});

	it('stays between 0 and 100', () => {
		expect(missionProgressPercent(9, 2, 1)).toBe(100);
		expect(missionProgressPercent(1, 2, -3)).toBe(0);
		expect(missionProgressPercent(1, 2, Number.NaN)).toBe(0);
		expect(missionProgressPercent(0, 2, 0.5)).toBe(0);
	});
});
