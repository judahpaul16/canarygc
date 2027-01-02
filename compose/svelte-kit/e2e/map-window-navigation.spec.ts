import { expect, test, waitForLink } from './fixtures';

test.describe('map window across page changes', () => {
	test('the planner map keeps its window and controls after navigating from the dashboard and back', async ({ page }) => {
		await page.goto('/dashboard');
		await page.locator('.map-btn[aria-label="Toggle map lock"]').waitFor({ timeout: 60_000 });
		await waitForLink(page);
		for (let i = 0; i < 3; i++) {
			await page.locator('.desktop-nav a[href="/mission-planner"]').click();
			await expect(page).toHaveURL(/\/mission-planner$/);
			await expect(page.locator('.map-btn[aria-label="Toggle fullscreen"]')).toBeVisible({ timeout: 15_000 });
			await expect(page.locator('#location-display')).toBeVisible();
			await page.locator('.desktop-nav a[href="/dashboard"]').click();
			await expect(page).toHaveURL(/\/dashboard$/);
			await expect(page.locator('.map-btn[aria-label="Toggle map lock"]')).toBeVisible({ timeout: 15_000 });
		}
	});
});
