import { expect, test } from './fixtures';

test.describe('gamepad autodetect', () => {
	test('connecting a gamepad opens the connect dialog once, and Cancel closes it', async ({ page }) => {
		await page.addInitScript(() => {
			const pad = {
				id: 'Test pad',
				index: 0,
				connected: true,
				mapping: 'standard',
				timestamp: 0,
				axes: [0, 0, 0, 0],
				buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 }))
			};
			(window as unknown as { padPlugged: boolean }).padPlugged = false;
			Object.defineProperty(navigator, 'getGamepads', {
				value: () => ((window as unknown as { padPlugged: boolean }).padPlugged ? [pad, null, null, null] : [null, null, null, null])
			});
		});
		await page.goto('/dashboard');
		await page.locator('.map-btn[aria-label="Toggle map lock"]').waitFor({ timeout: 60_000 });
		const dialog = page.locator('[role="dialog"]', { hasText: 'Connect a gamepad' });
		await expect(dialog).toHaveCount(0);
		await page.evaluate(() => {
			(window as unknown as { padPlugged: boolean }).padPlugged = true;
			window.dispatchEvent(new Event('gamepadconnected'));
			window.dispatchEvent(new Event('gamepadconnected'));
		});
		await expect(dialog).toHaveCount(1);
		await expect(dialog.getByRole('button', { name: 'Start flying' })).toBeEnabled({ timeout: 5_000 });
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await expect(dialog).toHaveCount(0);
	});
});
