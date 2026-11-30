import { defineConfig, mergeConfig } from 'vite';

import baseConfig from './vite.config.js';

// Team preview: a production build served by `vite preview` on 127.0.0.1,
// reached only through a Cloudflare Tunnel. The browser talks to a single
// origin; `/api` is proxied to a preview API that also listens on 127.0.0.1.
// See docs/operations/team-preview.md.
const apiOrigin =
  process.env.MALAZ_PREVIEW_API_ORIGIN ?? 'http://127.0.0.1:3001';
// Public hostnames the preview answers for (comma separated). Vite rejects
// any other Host header, so the preview cannot be reached under a name the
// tunnel was not configured for.
const allowedHosts = (process.env.MALAZ_PREVIEW_HOSTS ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);

const noIndex = 'noindex, nofollow, noarchive, nosnippet';

const previewOnly = {
  name: 'malaz-team-preview',
  transformIndexHtml: (html) =>
    html.replace(
      '<meta charset="UTF-8" />',
      `<meta charset="UTF-8" />\n    <meta name="robots" content="${noIndex}" />`,
    ),
  configurePreviewServer(server) {
    server.middlewares.use('/robots.txt', (_request, response) => {
      response.setHeader('Content-Type', 'text/plain; charset=utf-8');
      response.end('User-agent: *\nDisallow: /\n');
    });
  },
};

export default mergeConfig(
  baseConfig,
  defineConfig({
    plugins: [previewOnly],
    define: {
      'import.meta.env.VITE_PREVIEW_NOTICE': JSON.stringify('true'),
    },
    build: { outDir: 'dist-preview', emptyOutDir: true },
    preview: {
      host: '127.0.0.1',
      port: 4173,
      strictPort: true,
      allowedHosts: ['localhost', '127.0.0.1', ...allowedHosts],
      headers: {
        'X-Robots-Tag': noIndex,
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      },
      // Forward as-is: X-Forwarded-For set by Cloudflare passes through
      // untouched, so the API (TRUST_PROXY=1) rate-limits per visitor.
      proxy: { '/api': { target: apiOrigin, xfwd: false } },
    },
  }),
);
