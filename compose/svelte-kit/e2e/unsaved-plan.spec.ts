import { expect, test, waitForLink } from './fixtures';

test.describe('unsaved plan cue', () => {
	test('Save & Load Mission shows the cue after a change and drops it after saving', async ({ page }) => {
		for (const path of ['save', 'update', 'load', 'unload']) {
			await page.route(`**/api/mission/${path}`, (route) => route.fulfill({ json: {} }));
		}
		await page.route('**/api/mission/checkExists', (route) => route.fulfill({ json: [] }));
		for (const path of ['clear_mission', 'load_mission']) {
			await page.route(`**/api/mavlink/${path}`, (route) => route.fulfill({ body: 'ok' }));
		}
		await page.route('**/api/mavlink/send_command', (route) => route.fulfill({ body: 'ok' }));
		await page.goto('/mission-planner');
		await page.locator('.map-btn[aria-label="Toggle fullscreen"]').waitFor({ timeout: 60_000 });
		await waitForLink(page);
		await page.addStyleTag({ content: '[class*="toast"] { display: none !important; }' });
		const save = page.getByRole('button', { name: /Save & Load Mission/ });
		const cue = save.locator('.unsaved-dot');

		await page.getByRole('button', { name: 'Clear Mission' }).click();
		await page.getByRole('dialog', { name: 'Clear Mission Plan' }).getByRole('button', { name: 'Confirm' }).click();
		await expect(cue).toHaveCount(0);

		const map = page.locator('.leaflet-container');
		const box = (await map.boundingBox())!;
		await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
		await expect(cue).toHaveCount(1, { timeout: 10_000 });
		await expect(save).toHaveAccessibleDescription('The plan has unsaved changes');

		await save.click();
		await page.getByRole('button', { name: 'Save without optimizing' }).click();
		await expect(cue).toHaveCount(0, { timeout: 15_000 });
	});
});
