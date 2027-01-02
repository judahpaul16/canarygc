import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { mapWindow, mapShell, mapPanel } from './map-window';
import { mapWindowStore, mapShellStore, mapPanelStore } from '../stores/mapStore';

function element(top: number) {
	return { getBoundingClientRect: () => ({ top, left: 10, width: 300, height: 200 }) } as unknown as HTMLElement;
}

beforeEach(() => {
	vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
	vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
	vi.stubGlobal('cancelAnimationFrame', vi.fn());
	vi.stubGlobal(
		'ResizeObserver',
		class {
			observe() {}
			disconnect() {}
		}
	);
	mapWindowStore.set(null);
	mapShellStore.set(null);
	mapPanelStore.set(null);
});

describe('map window registration', () => {
	it('keeps the newer window when the older one unmounts after it, as a hot reload does', () => {
		const older = mapWindow(element(100), { overlay: true });
		mapWindow(element(120), { overlay: true });
		older.destroy();
		expect(get(mapWindowStore)?.top).toBe(120);
	});

	it('keeps the newer shell and panel the same way', () => {
		const shell = mapShell(element(5));
		mapShell(element(6));
		shell.destroy();
		expect(get(mapShellStore)?.top).toBe(6);
		const panel = mapPanel(element(7));
		mapPanel(element(8));
		panel.destroy();
		expect(get(mapPanelStore)?.top).toBe(8);
	});

	it('clears the window when its only owner unmounts', () => {
		const only = mapWindow(element(100), { overlay: false });
		only.destroy();
		expect(get(mapWindowStore)).toBeNull();
	});
});
