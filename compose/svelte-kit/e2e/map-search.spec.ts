import { expect, test, waitForLink } from './fixtures';

const PLACES = [
	{ label: 'Piedmont Park, Atlanta, Georgia, United States', lat: 33.789, lon: -84.3719, extent: [-84.3789, 33.7962, -84.3678, 33.7819] },
	{ label: 'Piedmont Park Drive, Atlanta, Georgia, United States', lat: 33.7801, lon: -84.3802, extent: null }
];

function viewportAt(page: import('@playwright/test').Page, lat: number, lon: number) {
	return page.waitForRequest(
		(req) => {
			const m = /\/api\/(?:airspace|hazards)\?bbox=([^&]+)/.exec(req.url());
			if (!m) return false;
			const [w, s, e, n] = decodeURIComponent(m[1]).split(',').map(Number);
			return lon > w && lon < e && lat > s && lat < n && e - w < 0.2;
		},
		{ timeout: 15_000 }
	);
}

async function openPlanner(page: import('@playwright/test').Page) {
	await page.goto('/mission-planner');
	await page.locator('.map-btn[aria-label="Toggle fullscreen"]').waitFor({ timeout: 60_000 });
	await waitForLink(page);
	await page.addStyleTag({ content: '[class*="toast"] { display: none !important; }' });
}

test.describe('map search', () => {
	test('an address jumps the planner map and lists the other matches', async ({ page }) => {
		await page.route('**/api/geocode?*', (route) => route.fulfill({ json: { places: PLACES } }));
		await openPlanner(page);
		const zoom = await page.locator('.leaflet-control-zoom').boundingBox();
		const bar = await page.locator('.map-search').boundingBox();
		expect(Math.abs(bar!.y - zoom!.y)).toBeLessThanOrEqual(1);
		expect(Math.abs(bar!.x - (zoom!.x + zoom!.width) - 8)).toBeLessThanOrEqual(1);

		const input = page.getByRole('searchbox', { name: 'Search address or coordinates' });
		await input.click();
		await input.fill('Piedmont Park');
		const first = viewportAt(page, PLACES[0].lat, PLACES[0].lon);
		await input.press('Enter');
		await first;
		const options = page.locator('.map-search .results [role="option"]');
		await expect(options).toHaveText(PLACES.map((p) => p.label));
		await expect(page.locator('.map-btn[aria-label="Toggle map lock"] i')).toHaveClass(/fa-lock-open/);

		const second = viewportAt(page, PLACES[1].lat, PLACES[1].lon);
		await options.nth(1).click();
		await second;
		await expect(page.locator('.map-search .results')).toHaveCount(0);
		await expect(input).toHaveValue(PLACES[1].label);
	});

	test('coordinates jump without a lookup', async ({ page }) => {
		let lookups = 0;
		await page.route('**/api/geocode?*', (route) => {
			lookups++;
			return route.fulfill({ json: { places: [] } });
		});
		await openPlanner(page);
		const input = page.getByRole('searchbox', { name: 'Search address or coordinates' });
		await input.fill(`40°26'46"N 79°58'56"W`);
		const moved = viewportAt(page, 40.44611, -79.98222);
		await input.press('Enter');
		await moved;
		await expect(page.locator('.map-btn[aria-label="Toggle map lock"] i')).toHaveClass(/fa-lock-open/);
		expect(lookups).toBe(0);
	});

	test('on a phone the search opens from its button and closes again', async ({ page }) => {
		await page.route('**/api/geocode?*', (route) => route.fulfill({ json: { places: PLACES } }));
		await page.setViewportSize({ width: 390, height: 844 });
		await openPlanner(page);
		const openBtn = page.getByRole('button', { name: 'Search the map' });
		const size = await openBtn.boundingBox();
		expect(size!.width).toBeGreaterThanOrEqual(24);
		await openBtn.click();
		const input = page.getByRole('searchbox', { name: 'Search address or coordinates' });
		await expect(input).toBeFocused();
		expect(await input.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
		const onTop = () =>
			page.evaluate(() => {
				const r = document.querySelector('.map-search')!.getBoundingClientRect();
				const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
				return hit?.closest('.map-search') ? 'map-search' : `${hit?.tagName}.${hit?.className}`;
			});
		await expect.poll(onTop).toBe('map-search');
		await page.getByRole('button', { name: 'Close search' }).click();
		await expect(openBtn).toBeVisible();
	});
});
