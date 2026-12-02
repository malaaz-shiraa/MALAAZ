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
    // Public hostnames are served over HTTPS only. Behind Cloudflare the
    // visitor's scheme arrives in X-Forwarded-Proto / CF-Visitor. Plain HTTP
    // never carries a password, a session or a tracking code: page loads are
    // redirected (308), everything else is refused before reaching the API.
    // Local access (127.0.0.1 / localhost) is unaffected.
    server.middlewares.use((request, response, next) => {
      const host = (request.headers.host ?? '').replace(/:\d+$/, '');
      // Only the configured public hostnames; anything else falls through to
      // Vite's own host check (403).
      const isPublic = allowedHosts.some((allowed) =>
        allowed.startsWith('.')
          ? host.endsWith(allowed) && host.length > allowed.length
          : host === allowed,
      );
      if (!isPublic) return next();
      const forwarded = String(request.headers['x-forwarded-proto'] ?? '')
        .split(',')[0]
        .trim();
      let scheme = forwarded;
      try {
        scheme ||= JSON.parse(request.headers['cf-visitor'] ?? '{}').scheme;
      } catch {
        scheme = '';
      }
      if (scheme === 'https') {
        response.setHeader('Strict-Transport-Security', 'max-age=31536000');
        return next();
      }
      response.setHeader('X-Robots-Tag', noIndex);
      if (request.method === 'GET' || request.method === 'HEAD') {
        response.statusCode = 308;
        response.setHeader('Location', `https://${host}${request.url}`);
        return response.end();
      }
      response.statusCode = 403;
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      return response.end(
        JSON.stringify({
          success: false,
          error: { code: 'HTTPS_REQUIRED', message: 'Use HTTPS' },
        }),
      );
    });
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
        // Origin-only Referer on cross-origin requests: the OpenStreetMap tile
        // policy requires browsers to send a Referer (a restrictive policy
        // that suppresses it gets tiles blocked). Paths never leave the site,
        // and nothing is sent on an HTTPS-to-HTTP downgrade. The API keeps
        // its own `no-referrer` (JSON responses).
        'Referrer-Policy': 'strict-origin-when-cross-origin',
      },
      // Forward as-is: X-Forwarded-For set by Cloudflare passes through
      // untouched, so the API (TRUST_PROXY=1) rate-limits per visitor.
      proxy: { '/api': { target: apiOrigin, xfwd: false } },
    },
  }),
);
