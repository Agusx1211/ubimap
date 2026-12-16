import { defineConfig } from 'vite';

// Link previews need absolute addresses, so the page head carries the public one.
const site = process.env.UBIMAP_SITE ?? 'https://agusx1211.github.io/ubimap/';

export default defineConfig({
  // A project site on GitHub Pages lives under /<repository>/.
  base: process.env.UBIMAP_BASE ?? '/',
  plugins: [{ name: 'site-address', transformIndexHtml: (html) => html.replaceAll('%SITE%', site) }],
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Reuse the map library and published evidence after UI edits.
          if (/\/node_modules\/(d3-|topojson-|internmap\/)/.test(id)) return 'cartography';
          if (/\/data\/(benchmarks|trade)\/[^/]+\.json$/.test(id)) return 'evidence';
        },
      },
    },
  },
  server: { host: '0.0.0.0', port: 5173, strictPort: true },
  preview: { host: '0.0.0.0', port: 5173, strictPort: true },
});
