import { expect, test, waitForLink } from './fixtures';

const GAP_PX = 10;

async function gaps(page: import('@playwright/test').Page) {
	return page.evaluate(() => {
		const frame = document.querySelector('.window-frame')!;
		const f = frame.getBoundingClientRect();
		const b = parseFloat(getComputedStyle(frame).borderTopWidth) || 0;
		const inner = { left: f.left + b, top: f.top + b, right: f.right - b, bottom: f.bottom - b };
		const r = (sel: string) => document.querySelector(sel)?.getBoundingClientRect() ?? null;
		const zoom = r('.leaflet-control-zoom') ?? r('.maplibregl-ctrl-top-left .maplibregl-ctrl-group');
		const controls = r('.map-controls');
		const toggle = r('#map-toggle');
		const search = r('.map-search');
		const info = r('.leaflet-control-attribution') ?? r('.maplibregl-ctrl-attrib');
		const round = (n: number) => Math.round(n);
		return {
			zoomLeft: zoom && round(zoom.left - inner.left),
			zoomTop: zoom && round(zoom.top - inner.top),
			controlsRight: controls && round(inner.right - controls.right),
			controlsTop: controls && round(controls.top - inner.top),
			toggleTop: toggle && round(toggle.top - inner.top),
			searchTop: search && round(search.top - inner.top),
			infoRight: info && round(inner.right - info.right),
			infoBottom: info && round(inner.bottom - info.bottom)
		};
	});
}

test.describe('map frame spacing', () => {
	test('controls sit the same distance from the map edge in the planner window and in fullscreen', async ({ page }) => {
		await page.goto('/mission-planner');
		await page.locator('.map-btn[aria-label="Toggle fullscreen"]').waitFor({ timeout: 60_000 });
		await waitForLink(page);
		await page.waitForTimeout(800);
		const windowed = await gaps(page);
		for (const [name, value] of Object.entries(windowed)) expect(value, `window ${name}`).toBe(GAP_PX);

		await page.click('.map-btn[aria-label="Toggle fullscreen"]', { force: true });
		await page.waitForTimeout(800);
		const full = await gaps(page);
		for (const [name, value] of Object.entries(full)) expect(value, `fullscreen ${name}`).toBe(GAP_PX);
	});
});
