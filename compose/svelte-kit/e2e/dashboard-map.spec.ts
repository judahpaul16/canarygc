import { expect, test, waitForLink } from './fixtures';

test.describe('dashboard map', () => {
	test('a locked vector basemap stays aligned with the map while it recenters', async ({ page }) => {
		await page.addInitScript(() => {
			localStorage.setItem('darkMode', 'true');
			sessionStorage.setItem('map.type', 'OpenStreetMap');
		});
		await page.goto('/dashboard');
		const lock = page.locator('.map-btn[aria-label="Toggle map lock"]');
		await lock.waitFor({ timeout: 60_000 });
		await waitForLink(page);
		await page.locator('.leaflet-gl-layer canvas').waitFor({ timeout: 30_000 });
		await page.waitForTimeout(1500);
		await page.evaluate(() => {
			const w = window as unknown as { worstPx: number; checks: number };
			w.worstPx = 0;
			w.checks = 0;
			const map = document.querySelector('.leaflet-container') as HTMLElement;
			const pane = document.querySelector('.leaflet-map-pane') as HTMLElement;
			const gl = document.querySelector('.leaflet-gl-layer') as HTMLElement;
			const check = () => {
				const m = map.getBoundingClientRect();
				const g = gl.getBoundingClientRect();
				w.worstPx = Math.max(w.worstPx, Math.abs(g.left - (m.left - m.width * 0.1)), Math.abs(g.top - (m.top - m.height * 0.1)));
				w.checks++;
			};
			const observer = new MutationObserver(check);
			observer.observe(pane, { attributes: true, attributeFilter: ['style'] });
			observer.observe(gl, { attributes: true, attributeFilter: ['style'] });
		});
		const locked = async () => (await lock.locator('i').getAttribute('class'))?.includes('fa-lock ') ?? false;
		const grab = await page.evaluate(() => {
			const r = document.querySelector('.window-frame')!.getBoundingClientRect();
			return { x: r.left + r.width * 0.3, y: r.top + r.height * 0.7 };
		});
		for (let i = 0; i < 4; i++) {
			if (await locked()) await lock.click();
			await page.mouse.move(grab.x, grab.y);
			await page.mouse.down();
			await page.mouse.move(grab.x + 160, grab.y - 90, { steps: 8 });
			await page.mouse.up();
			await page.waitForTimeout(300);
			await lock.click();
			await page.waitForTimeout(400);
		}
		const { worstPx, checks } = await page.evaluate(() => {
			const w = window as unknown as { worstPx: number; checks: number };
			return { worstPx: w.worstPx, checks: w.checks };
		});
		const layout = await page.evaluate(() => ({
			maps: document.querySelectorAll('.leaflet-container').length,
			gl: document.querySelectorAll('.leaflet-gl-layer').length,
			lockInMap: !!document.querySelector('.map-btn[aria-label="Toggle map lock"]')?.closest('.leaflet-container'),
			lockClass: document.querySelector('.map-btn[aria-label="Toggle map lock"] i')?.className
		}));
		expect(checks, `the lock toggles moved the map (${JSON.stringify(layout)})`).toBeGreaterThan(0);
		expect(worstPx, `after ${checks} map moves the basemap was up to ${worstPx.toFixed(1)} px off the map`).toBeLessThan(1.5);
	});
});
