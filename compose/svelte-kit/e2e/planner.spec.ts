import { expect, test, waitForLink } from './fixtures';

function visibleDotCenter(): { x: number; y: number } | null {
	const canvas = document.querySelector('.leaflet-obstacles-pane canvas') as HTMLCanvasElement | null;
	const map = document.querySelector('.leaflet-container');
	if (!canvas || !map || !canvas.width || !canvas.height) return null;
	const c = canvas.getBoundingClientRect();
	const v = map.getBoundingClientRect();
	const sx = canvas.width / c.width;
	const sy = canvas.height / c.height;
	const x0 = Math.max(0, Math.ceil((v.left + v.width * 0.2 - c.left) * sx));
	const x1 = Math.min(canvas.width, Math.floor((v.left + v.width * 0.8 - c.left) * sx));
	const y0 = Math.max(0, Math.ceil((v.top + v.height * 0.2 - c.top) * sy));
	const y1 = Math.min(canvas.height, Math.floor((v.top + v.height * 0.8 - c.top) * sy));
	if (x1 <= x0 || y1 <= y0) return null;
	const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
	const painted = (x: number, y: number) => data[(y * canvas.width + x) * 4 + 3] > 200;
	for (let y = y0; y < y1; y++) {
		for (let x = x0; x < x1; x++) {
			if (!painted(x, y)) continue;
			let ax = 0;
			let ay = 0;
			let n = 0;
			for (let dy = 0; dy <= 14; dy++) {
				for (let dx = -14; dx <= 14; dx++) {
					if (y + dy < canvas.height && x + dx >= 0 && x + dx < canvas.width && painted(x + dx, y + dy)) {
						ax += x + dx;
						ay += y + dy;
						n++;
					}
				}
			}
			return { x: c.left + ax / n / sx, y: c.top + ay / n / sy };
		}
	}
	return null;
}

test.describe('mission planner window', () => {
	test.beforeEach(async ({ page }) => {
		await page.goto('/mission-planner');
		// The window chrome mounts once the map registers the page's window
		// rect; a fixed sleep races the dev server's module waterfall.
		await page.locator('.map-btn[aria-label="Toggle fullscreen"]').waitFor({ timeout: 60_000 });
		await waitForLink(page);
		await page.waitForTimeout(800);
	});

	test('map controls receive clicks and toggle', async ({ page }) => {
		for (const label of [
			'Toggle fullscreen',
			'Toggle map lock',
			'Toggle airspace overlay',
			'Toggle LAANC ceiling grid',
			'Toggle obstacles',
			'Toggle live air traffic'
		]) {
			// The map floats over the page grid on a fixed overlay; for a beat
			// after mount a control's center still hits the grid cell beneath it,
			// so the hit test polls until the control settles on top.
			await expect
				.poll(
					async () =>
						page.evaluate((l) => {
							const btn = document.querySelector(`.map-btn[aria-label="${l}"]`);
							if (!btn) return false;
							const r = btn.getBoundingClientRect();
							const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
							return hit === btn || btn.contains(hit);
						}, label),
					{ timeout: 10_000 }
				)
				.toBe(true);
		}
		const lock = page.locator('.map-btn[aria-label="Toggle map lock"]');
		const before = await lock.locator('i').getAttribute('class');
		await lock.click();
		await expect
			.poll(async () => lock.locator('i').getAttribute('class'), { timeout: 10_000 })
			.not.toBe(before);
		await lock.click();
	});

	test('double-click seeds a takeoff and adds a waypoint', async ({ page }) => {
		const before = await page.evaluate(
			() => document.querySelectorAll('.leaflet-marker-pane img').length
		);
		const frame = await page.evaluate(() => {
			const r = document.querySelector('.window-frame')!.getBoundingClientRect();
			return { x: r.left + r.width * 0.35, y: r.top + r.height * 0.6 };
		});
		await page.mouse.dblclick(frame.x, frame.y);
		await expect
			.poll(
				async () =>
					page.evaluate(() => document.querySelectorAll('.leaflet-marker-pane img').length),
				{ timeout: 10_000 }
			)
			.toBeGreaterThan(before + 1);
	});

	test('map type toggle cycles Satellite, 3D Buildings, and Streets', async ({ page }) => {
		// Three map mounts through software WebGL need more than the default
		// budget on a loaded host.
		test.setTimeout(120_000);
		const readLabel = () =>
			page.evaluate(() => document.querySelector('#map-toggle span span')?.textContent);
		const seen = new Set<string>([(await readLabel()) ?? '']);
		for (let i = 0; i < 3; i++) {
			await page.click('#map-toggle');
			await page.waitForTimeout(800);
			seen.add((await readLabel()) ?? '');
		}
		expect([...seen].sort()).toEqual(['3D Buildings', 'Satellite', 'Streets']);
	});

	test('survey pattern generates serpentine waypoints from clicked corners', async ({ page }) => {
		const before = await page.evaluate(
			() => document.querySelectorAll('.leaflet-marker-pane img').length
		);
		await page.click('button:has-text("Survey Pattern")');
		await page.waitForTimeout(500);
		const frame = await page.evaluate(() => {
			const r = document.querySelector('.window-frame')!.getBoundingClientRect();
			return { left: r.left, top: r.top, w: r.width, h: r.height };
		});
		for (const [fx, fy] of [
			[0.3, 0.35],
			[0.6, 0.35],
			[0.6, 0.65],
			[0.3, 0.65]
		]) {
			await page.mouse.click(frame.left + frame.w * fx, frame.top + frame.h * fy);
			await page.waitForTimeout(450);
		}
		await page.mouse.dblclick(frame.left + frame.w * 0.45, frame.top + frame.h * 0.5);
		await page.getByLabel('Transect spacing (m)').fill('40');
		await page.getByLabel('Grid angle from north (deg)').fill('90');
		await page.getByLabel('Altitude (m)').fill('35');
		await page.click('button:has-text("Generate")');
		await expect
			.poll(
				async () =>
					page.evaluate(() => document.querySelectorAll('.leaflet-marker-pane img').length),
				{ timeout: 10_000 }
			)
			.toBeGreaterThan(before + 3);
	});

	test('one click on an obstacle opens one info modal', async ({ page }) => {
		let served = 0;
		await page.route('**/api/hazards?*', async (route) => {
			const bbox = new URL(route.request().url()).searchParams.get('bbox')!.split(',').map(Number);
			served += 1;
			await route.fulfill({
				json: {
					ceilings: [],
					obstacles: Array.from({ length: 81 }, (_, i) => ({
						lat: bbox[1] + ((bbox[3] - bbox[1]) * (Math.floor(i / 9) + 0.5)) / 9,
						lon: bbox[0] + ((bbox[2] - bbox[0]) * ((i % 9) + 0.5)) / 9,
						type: 'TOWER',
						aglFt: 320,
						amslFt: 1200
					})),
					obstaclesTruncated: false
				}
			});
		});
		const obstacles = page.locator('.map-btn[aria-label="Toggle obstacles"]');
		if (!((await obstacles.locator('i').getAttribute('class'))?.includes('text-') ?? false)) await obstacles.click();
		const center = await page.evaluate(() => {
			const r = document.querySelector('.leaflet-container')!.getBoundingClientRect();
			return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
		});
		await page.mouse.move(center.x, center.y);
		await page.mouse.wheel(0, -100);
		await expect.poll(() => served, { timeout: 15_000 }).toBeGreaterThan(0);
		let dot: { x: number; y: number } | null = null;
		for (let tries = 0; tries < 30 && !dot; tries++) {
			dot = await page.evaluate(visibleDotCenter);
			if (!dot) await page.waitForTimeout(500);
		}
		if (!dot) throw new Error('the stubbed obstacle was never drawn on the obstacles canvas');
		await page.evaluate(() => {
			const w = window as unknown as { opened: number[]; clickedAt: number };
			w.opened = [];
			w.clickedAt = 0;
			document.addEventListener('pointerup', () => (w.clickedAt = performance.now()), true);
			const seen = new WeakSet<Element>();
			new MutationObserver(() => {
				for (const dialog of document.querySelectorAll('[role="dialog"]')) {
					if (seen.has(dialog)) continue;
					seen.add(dialog);
					if (dialog.textContent?.includes('320 ft AGL')) w.opened.push(Math.round(performance.now() - w.clickedAt));
				}
			}).observe(document.body, { childList: true, subtree: true });
		});
		await page.mouse.click(dot.x, dot.y);
		await page.waitForTimeout(1000);
		const opened = await page.evaluate(() => (window as unknown as { opened: number[] }).opened);
		expect(opened, `modals opened at [${opened.join(', ')}] ms after a click at ${Math.round(dot.x)},${Math.round(dot.y)}`).toHaveLength(1);
		await expect(page.locator('[role="dialog"]', { hasText: '320 ft AGL' })).toHaveCount(1);
	});

	test('overlay toggles persist across a reload', async ({ page }) => {
		const airspace = page.locator('.map-btn[aria-label="Toggle airspace overlay"] i');
		const wasOn = (await airspace.getAttribute('class'))?.includes('text-') ?? false;
		await airspace.click();
		await page.waitForTimeout(400);
		await page.reload();
		await page.locator('.map-btn[aria-label="Toggle airspace overlay"]').waitFor({ timeout: 60_000 });
		const isOn = (await airspace.getAttribute('class'))?.includes('text-') ?? false;
		expect(isOn).toBe(!wasOn);
		await airspace.click();
	});
});
