import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

/** Code of the three doors goes in folders of its own, so a till can leave out what is not for it. */
const doorOf = (files: string[]) =>
  ['till', 'owner', 'admin'].find((door) => files.some((f) => `/${f}`.includes(`/src/${door}/`)));
const folder = (door?: string) => (door ? `assets/${door}/[name]-[hash]` : 'assets/[name]-[hash]');
/**
 * The screens about money and what all later screens share. Not `Balance` and `Both`: the selling screen has them, and
 * it must not wait for the rest.
 */
const LATER = /\/src\/till\/(debts|drawer|expenses|kit\/(?!Balance|Both))/;

export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        chunkFileNames: (chunk) => `${folder(doorOf(chunk.moduleIds))}.js`,
        // in one file, because a till loads them together anyway and many small ones are packed worse
        codeSplitting: { includeDependenciesRecursively: false, groups: [{ name: 'later', test: LATER }] },
        assetFileNames: (asset) => `${folder(doorOf(asset.originalFileNames))}[extname]`,
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt', // a new version waits: the cashier is never reloaded in the middle of a sale
      includeAssets: ['fonts/*.woff2', 'app-icon.svg', 'favicon-32.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['assets/owner/**', 'assets/admin/**'], // a till never needs them, and they need the network anyway
        // the kept page names owner and admin chunks that are gone after the next release: ask the server for theirs
        navigateFallbackDenylist: [/^\/api\//, /^\/(owner|admin)(\/|$)/],
      },
      manifest: {
        name: 'محلّي',
        short_name: 'محلّي',
        lang: 'ar',
        dir: 'rtl',
        start_url: '/',
        scope: '/',
        display: 'fullscreen',
        display_override: ['fullscreen', 'standalone'],
        theme_color: '#14202B',
        background_color: '#F6C877',
        icons: [
          { src: '/app-icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/app-icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  server: { proxy: { '/api': 'http://localhost:8080' } },
  test: { include: ['test/**/*.test.{ts,tsx}'] },
});
