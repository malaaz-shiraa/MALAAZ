import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

import { pwaManifest } from './src/pwa/config.js';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'service-worker.js',
      injectRegister: null,
      registerType: 'prompt',
      includeManifestIcons: false,
      manifest: pwaManifest,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Staff and administration screens need the API anyway; citizens do
        // not download them at install. They load on demand when online, and
        // RouteErrorBoundary explains when they cannot.
        globIgnores: [
          '**/node_modules/**',
          // The source logo and install icons are not needed offline: the
          // header uses icons/malaz-icon.svg (precached).
          '**/icons/malaz.svg',
          '**/icons/icon-*.png',
          '**/icons/apple-touch-icon.png',
          '**/assets/Staff*.js',
          '**/assets/AccessDeniedPage-*.js',
          '**/assets/AdminCentersPage-*.js',
          '**/assets/Organization*.js',
          '**/assets/CenterOwnershipPage-*.js',
          '**/assets/CenterStatusPanel-*.js',
          '**/assets/AuditLog-*.js',
          '**/assets/Dialog-*.js',
          '**/assets/OrgCentersMap-*.js',
        ],
        rollupFormat: 'iife',
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    rollupOptions: {
      // 12-character content hashes. The longer hash also gave every file a
      // new URL at the public launch, away from responses a CDN had cached
      // for the previous build's file names.
      output: {
        entryFileNames: 'assets/[name]-[hash:12].js',
        chunkFileNames: 'assets/[name]-[hash:12].js',
        assetFileNames: 'assets/[name]-[hash:12][extname]',
      },
    },
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3000',
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
  },
});
