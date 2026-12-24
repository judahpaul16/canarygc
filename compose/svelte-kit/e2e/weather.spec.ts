import { expect, test } from './fixtures';

const observedAt = Math.floor(Date.now() / 1000) - 600;
const details = {
	model: {
		tempC: 4.3, humidityPct: 79, dewpointC: 1, visibilityM: 20400, cloudPct: 100, cloudLowPct: 2, cloudMidPct: 100,
		cloudHighPct: 100, windMs: 6, windDir: 295, gustMs: 10.5, pressureHpa: 1013.2, precipitationMm: 0,
		rainChancePct: 4, freezingLevelM: 2700, sunriseLocal: '07:39', sunsetLocal: '17:34'
	},
	metars: [
		{
			station: 'KFTY', name: 'Atlanta/Fulton', observedAt, distanceM: 14000, bearingDeg: 270, category: 'MVFR',
			visibilitySm: '4', ceiling: 1800, windDir: 290, windKt: 12, gustKt: 19, weather: '-RA',
			clouds: [{ cover: 'BKN', baseFt: 1800 }], tempC: 4, dewpointC: 1, altimeterHpa: 1014, raw: 'METAR KFTY TEST'
		}
	],
	taf: 'failed'
};

test.beforeEach(async ({ context }) => {
	await context.route('**/api/weather?*', (route) => route.fulfill({ json: details }));
	await context.route('**/geoserver/ows**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: '' }));
});

for (const page_ of ['/dashboard', '/mission-planner']) {
	test(`weather card on ${page_} opens the details`, async ({ page }) => {
		await page.goto(page_);
		const card = page.locator('button.weather');
		await card.waitFor({ timeout: 60_000 });
		const dialog = page.getByRole('dialog', { name: 'Weather Details' });
		await expect(async () => {
			if (!(await dialog.isVisible())) await card.click({ timeout: 2_000 });
			await expect(dialog).toBeVisible({ timeout: 1_000 });
		}).toPass({ timeout: 30_000 });
		await expect(dialog.locator('[data-field="visibility"]')).toContainText('4 statute miles');
		await expect(dialog.locator('[data-field="ceiling"]')).toContainText('1,800 ft AGL');
		await expect(dialog.locator('[data-field="category"]')).toContainText('MVFR');
		await expect(dialog).toContainText('METAR KFTY TEST');
		await expect(dialog).toContainText('The TAF could not be loaded');
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
	});
}

test('radar is off until its button is pressed', async ({ page }) => {
	const requests: string[] = [];
	page.on('request', (r) => {
		if (r.url().includes('/geoserver/ows')) requests.push(r.url());
	});
	await page.goto('/mission-planner');
	const button = page.getByRole('button', { name: 'Toggle weather radar' });
	await button.waitFor({ timeout: 60_000 });
	await page.waitForTimeout(1_500);
	expect(requests).toEqual([]);
	await button.click();
	await expect.poll(() => requests.length, { timeout: 10_000 }).toBeGreaterThan(0);
	await expect(button).toHaveAttribute('aria-pressed', 'true');
	await button.click();
	await expect(page.locator('.leaflet-radar-pane img')).toHaveCount(0);
});

for (const width of [360, 440]) {
	test(`MAV position on a ${width} px phone fits the corner and collapses`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/mission-planner');
		const pill = page.getByRole('button', { name: 'Toggle MAV position' });
		await pill.waitFor({ timeout: 60_000 });
		await expect(page.locator('#location-display')).toBeHidden();
		await expect(pill).toHaveText(/-?\d+\.\d{6}, -?\d+\.\d{6}\s+\d+°\s+-?\d+\.\d m/);
		expect((await pill.boundingBox())!.height).toBe(24);
		const creditsToggle = page.getByRole('button', { name: 'Toggle map credits' });
		const toggleAt = (await creditsToggle.boundingBox())!;
		await creditsToggle.click();
		await expect(pill).toHaveAttribute('aria-expanded', 'false');
		const icon = (await pill.boundingBox())!;
		const credits = (await page.locator('.leaflet-control-attribution').boundingBox())!;
		expect(icon.width).toBe(24);
		expect(credits.x).toBeGreaterThan(icon.x + icon.width + 4);
		expect(await creditsToggle.boundingBox()).toEqual(toggleAt);
		await creditsToggle.click();
		await expect(pill).toHaveAttribute('aria-expanded', 'true');
		await creditsToggle.click();
		await pill.click();
		await expect(page.locator('.attribution-credits')).toBeHidden();
		await expect(pill).toHaveAttribute('aria-expanded', 'true');
		await pill.click();
		await expect(pill).toHaveAttribute('aria-expanded', 'false');
	});
}

test('3D map credits and the MAV position never overlap on a phone', async ({ page }) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 393, height: 852 });
	await page.addInitScript(() => sessionStorage.setItem('map.type', '3D'));
	await page.goto('/mission-planner');
	const toggle = page.locator('.maplibregl-ctrl-attrib-button');
	await toggle.waitFor({ timeout: 60_000 });
	const pill = page.locator('.mav-pill');
	await expect(pill).toHaveAttribute('aria-expanded', 'true');
	await toggle.evaluate((button: HTMLElement) => button.click());
	await expect(pill).toHaveAttribute('aria-expanded', 'false');
	const [icon, credits] = await page.evaluate(() =>
		['.mav-pill', '.maplibregl-ctrl-attrib'].map((s) => {
			const { left, right, bottom } = document.querySelector(s)!.getBoundingClientRect();
			return { left, right, bottom };
		})
	);
	expect(credits.left).toBeGreaterThan(icon.right + 4);
	expect(credits.bottom).toBeCloseTo(icon.bottom, 0);
});

test('map credits start collapsed and open on click', async ({ page }) => {
	await page.goto('/mission-planner');
	const toggle = page.getByRole('button', { name: 'Toggle map credits' });
	await toggle.waitFor({ timeout: 60_000 });
	const credits = page.locator('.leaflet-control-attribution .attribution-credits');
	await expect(credits).toBeHidden();
	const info = page.locator('#location-display');
	await expect(info).toContainText('MAV Location');
	const collapsed = (await info.boundingBox())!;
	await toggle.click();
	await expect(credits).toContainText('Leaflet');
	const opened = (await info.boundingBox())!;
	expect([opened.x, opened.y]).toEqual([collapsed.x, collapsed.y]);
	const bar = (await page.locator('.leaflet-control-attribution').boundingBox())!;
	expect(bar.x).toBeGreaterThan(opened.x + opened.width);
	await toggle.click();
	await expect(credits).toBeHidden();
});
