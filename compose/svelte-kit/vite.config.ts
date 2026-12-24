import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { sveltekit } from '@sveltejs/kit/vite';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['cookie', 'localStorage', 'baseLocale'],
			emitTsDeclarations: true
		}),

		sveltekit({
			// Consult https://kit.svelte.dev/docs/integrations#preprocessors
			// for more information about preprocessors
			preprocess: vitePreprocess(),

			// adapter-auto only supports some environments, see https://kit.svelte.dev/docs/adapter-auto for a list.
			// If your environment is not supported, or you settled on a specific environment, switch out the adapter.
			// See https://kit.svelte.dev/docs/adapters for more information about adapters.
			adapter: adapter({ precompress: true }),
			serviceWorker: { register: false }
		})
	],
	server: {
	  host: true,
	  port: 5173,
	  watch: {
	    ignored: ['**/*.db', '**/*.db-wal', '**/*.db-shm']
	  }
	},
	// Prebundled up front so lazily visited pages never trigger a mid-session
	// re-optimization, which splits the module graph across cache versions.
	optimizeDeps: {
	  include: [
	    'mavlink-mappings/dist/lib/minimal',
	    'mavlink-mappings/dist/lib/common',
	    'mavlink-mappings/dist/lib/ardupilotmega',
	    'leaflet',
	    'maplibre-gl',
	    '@maplibre/maplibre-gl-leaflet'
	  ]
	}
});
