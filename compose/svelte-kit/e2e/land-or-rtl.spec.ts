import { expect, test, waitForLink } from './fixtures';

test.describe('land button against SITL', () => {
	test.skip(process.env.E2E_SITL !== '1', 'set E2E_SITL=1 with the SITL profile running');
	test.setTimeout(240_000);

	test('the land dialog offers land or return to launch, and each engages its mode', async ({ page }) => {
		await page.goto('/dashboard');
		await waitForLink(page);
		const mode = page.getByText(/^Mode: /).first();
		await expect(mode).not.toHaveText(/Unknown/, { timeout: 60_000 });

		const takeoffButton = page.locator('.circular-button:has(i.fa-plane-departure)');
		await takeoffButton.click({ force: true });
		const takeoffDialog = page.locator('[role="dialog"]', { hasText: 'Confirm Takeoff' });
		await takeoffDialog.locator('input[type="number"]').fill('40');
		await takeoffDialog.getByRole('button', { name: 'Confirm' }).click();
		const warnings = page.getByRole('dialog', { name: 'Pre-flight warnings' });
		const land = page.locator('.circular-button:has(i.fa-plane-arrival)');
		await expect(warnings.or(land)).toBeVisible({ timeout: 60_000 });
		if (await warnings.isVisible()) {
			const attest = warnings.locator('input[type="checkbox"]');
			if (await attest.count()) await attest.check();
			await warnings.getByRole('button', { name: 'Confirm' }).click();
		}
		await land.waitFor({ timeout: 60_000 });
		await page.waitForTimeout(20_000);
		const dialog = page.locator('[role="dialog"]', { hasText: 'Land now, or return to launch?' });

		const choose = async (value: 'land' | 'rtl') => {
			await land.click({ force: true });
			await expect(dialog).toHaveCount(1);
			const select = dialog.locator('select');
			const options = select.locator('option');
			await expect(options).toHaveCount(2);
			await expect(options.nth(0)).toHaveText(/Land here|Autoland at the launch point|Fly the mission's landing sequence/);
			await expect(options.nth(1)).toHaveText('Return to launch');
			await expect(select).toHaveValue('land');
			await select.selectOption(value);
			await dialog.getByRole('button', { name: 'Confirm' }).click();
			await expect(dialog).toHaveCount(0);
		};

		await choose('rtl');
		await expect(mode).toHaveText(/RTL/, { timeout: 15_000 });

		await choose('land');
		await expect(mode).toHaveText(/LAND|AUTO/, { timeout: 30_000 });
	});
});
