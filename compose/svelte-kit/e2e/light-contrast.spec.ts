import { expect, test } from './fixtures';

test.describe('light mode', () => {
	test('dashboard text and icons meet WCAG contrast', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('darkMode', 'false'));
		await page.goto('/dashboard');
		await page.locator('.map-btn[aria-label="Toggle map lock"]').waitFor({ timeout: 60_000 });
		await page.waitForTimeout(3000);
		const failing = await page.evaluate(() => {
			const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
			probe.canvas.width = probe.canvas.height = 1;
			type Rgba = { r: number; g: number; b: number; a: number };
			const parse = (c: string): Rgba | null => {
				if (!c || c === 'transparent') return null;
				probe.clearRect(0, 0, 1, 1);
				probe.fillStyle = '#000000';
				probe.fillStyle = c;
				probe.fillRect(0, 0, 1, 1);
				const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
				return { r, g, b, a: a / 255 };
			};
			const lum = (c: Rgba) => {
				const f = (v: number) => {
					const s = v / 255;
					return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
				};
				return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
			};
			const over = (top: Rgba, base: Rgba): Rgba => ({
				r: top.r * top.a + base.r * (1 - top.a),
				g: top.g * top.a + base.g * (1 - top.a),
				b: top.b * top.a + base.b * (1 - top.a),
				a: 1
			});
			const background = (el: Element) => {
				const rect = el.getBoundingClientRect();
				const x = Math.min(innerWidth - 1, Math.max(0, rect.left + Math.min(4, rect.width / 2)));
				const y = Math.min(innerHeight - 1, Math.max(0, rect.top + rect.height / 2));
				const layers: Rgba[] = [];
				const fill = (style: CSSStyleDeclaration) => {
					const c = parse(style.backgroundColor);
					const alpha = c ? c.a * Number(style.opacity) : 0;
					if (c && alpha > 0) layers.push({ ...c, a: alpha });
					return alpha >= 0.999;
				};
				for (const e of document.elementsFromPoint(x, y)) {
					if (e !== el && el.contains(e)) continue;
					const after = getComputedStyle(e, '::after');
					if (after.content !== 'none' && fill(after)) break;
					if (fill(getComputedStyle(e))) break;
					const before = getComputedStyle(e, '::before');
					if (before.content !== 'none' && fill(before)) break;
				}
				let base: Rgba = { r: 255, g: 255, b: 255, a: 1 };
				for (const layer of layers.reverse()) base = over(layer, base);
				return base;
			};
			const ratio = (a: Rgba, b: Rgba) => {
				const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
				return (x + 0.05) / (y + 0.05);
			};
			const out: string[] = [];
			const consider = (el: Element, label: string, color: string, icon: boolean) => {
				if (el.closest('.hud, button:disabled')) return;
				const rect = el.getBoundingClientRect();
				if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight) return;
				const style = getComputedStyle(el);
				if (style.visibility === 'hidden') return;
				const fg = parse(color);
				if (!fg) return;
				let alpha = fg.a;
				for (let e: Element | null = el; e; e = e.parentElement) alpha *= Number(getComputedStyle(e).opacity);
				if (alpha === 0) return;
				const bg = background(el);
				const size = parseFloat(style.fontSize);
				const large = size >= 24 || (Number(style.fontWeight) >= 700 && size >= 18.66);
				const need = icon || large ? 3 : 4.5;
				const got = ratio(over({ ...fg, a: alpha }, bg), bg);
				if (got < need) out.push(`${got.toFixed(2)}:1 (needs ${need}) ${label}`);
			};
			const root = document.querySelector('.dashboard')!;
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			for (let n = walker.nextNode(); n; n = walker.nextNode()) {
				const text = n.textContent?.trim();
				if (text && n.parentElement) consider(n.parentElement, `"${text.slice(0, 40)}"`, getComputedStyle(n.parentElement).color, false);
			}
			for (const input of root.querySelectorAll('input[placeholder]')) {
				consider(input, `placeholder "${(input as HTMLInputElement).placeholder}"`, getComputedStyle(input, '::placeholder').color, false);
			}
			for (const icon of root.querySelectorAll('i.fas, i.far, i.fa')) {
				consider(icon, `icon ${icon.className}`, getComputedStyle(icon).color, true);
			}
			return out;
		});
		expect(failing, failing.join('\n')).toEqual([]);
	});
});
