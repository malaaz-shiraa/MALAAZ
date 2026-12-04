// Shared helpers for the browser suites (tests/browser/run.sh starts the
// stack and passes its addresses through the environment).
import { readFileSync } from 'node:fs';

import { chromium } from 'playwright-core';

export const BASE =
  process.env.MALAZ_BROWSER_BASE_URL ?? 'http://127.0.0.1:4290';
export const SHOTS = process.env.MALAZ_BROWSER_SHOTS_DIR ?? null;
export const CONNINFO = process.env.MALAZ_BROWSER_PG_CONNINFO ?? null;

// Viewport widths required by the release checklist.
export const WIDTHS = (
  process.env.MALAZ_BROWSER_WIDTHS ?? '360,390,430,768,1024,1280,1440,1680'
)
  .split(',')
  .map(Number)
  .filter((width) => Number.isInteger(width) && width > 0);

// tab-separated: username, role, password (written by provision.mjs, mode 600)
export function readAccounts(
  file = process.env.MALAZ_BROWSER_ACCOUNTS ?? 'accounts.tsv',
) {
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => {
        const [username, , password] = line.split('\t');
        return [username, password];
      }),
  );
}

// System Chrome: MALAZ_CHROME_PATH, otherwise Playwright's "chrome" channel
// (the standard install location). Playwright browsers are never downloaded.
export function launchBrowser() {
  const executablePath = process.env.MALAZ_CHROME_PATH;
  return chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
  });
}

export function createReport(name) {
  const results = [];
  return {
    note(ok, what, { quiet = false } = {}) {
      const line = `${ok ? 'PASS' : 'FAIL'} ${what}`;
      results.push(line);
      if (!ok || !quiet) console.log(line);
    },
    finish() {
      const passed = results.filter((line) => line.startsWith('PASS')).length;
      const failed = results.length - passed;
      console.log(`[${name}] ${passed} passed, ${failed} failed`);
      if (failed > 0) process.exitCode = 1;
    },
    abort(error) {
      console.error(`[${name}] SCRIPT ERROR`, error?.stack ?? error);
      const passed = results.filter((line) => line.startsWith('PASS')).length;
      console.log(`[${name}] ${passed} passed before the error`);
      process.exitCode = 1;
      // An open browser keeps the event loop alive, so setting the exit code
      // alone would leave the suite hanging. Exit after the output is
      // flushed; Playwright closes the browsers it launched on exit.
      setTimeout(() => process.exit(1), 1000);
    },
  };
}

// Collects unexpected HTTP errors and console errors. The anonymous session
// probe (GET /auth/me → 401) is expected on citizen pages; `allow` lists
// further deliberate probes as (status, method, url) predicates.
export function createErrorWatcher({ allow = () => false } = {}) {
  const errors = [];
  function watch(page, label = '') {
    let expected = 0;
    page.on('response', (response) => {
      const status = response.status();
      if (status < 400) return;
      const url = response.url();
      const method = response.request().method();
      if (status === 401 && url.endsWith('/api/v1/auth/me')) expected += 1;
      else if (allow(status, method, url)) expected += 1;
      else errors.push(`${label} HTTP ${status} ${method} ${url}`);
    });
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      if (/status of 4\d\d/.test(message.text()) && expected > 0) {
        expected -= 1;
        return;
      }
      errors.push(`${label} ${page.url()} ${message.text().slice(0, 160)}`);
    });
    page.on('pageerror', (error) =>
      errors.push(`${label} pageerror ${error.message.slice(0, 160)}`),
    );
  }
  return { watch, errors };
}

export async function getJson(path, init) {
  const response = await fetch(`${BASE}/api/v1${path}`, init);
  return {
    status: response.status,
    headers: response.headers,
    body: await response.json().catch(() => null),
  };
}

export async function staffLogin(context, username, password) {
  const page = await context.newPage();
  await page.goto(`${BASE}/staff/login`);
  await page.getByLabel('اسم المستخدم').fill(username);
  await page.getByLabel('كلمة المرور', { exact: true }).fill(password);
  await page.locator('button[type=submit]').click();
  await page.waitForURL(/\/staff\/?$/, { timeout: 15_000 });
  return page;
}

// API call from inside a logged-in page, with cookies and the CSRF header
// exactly as the app sends them.
export function staffApi(page, path, { method = 'GET', body } = {}) {
  return page.evaluate(
    async ({ path, method, body }) => {
      const csrf = document.cookie
        .split('; ')
        .find((cookie) => cookie.startsWith('malaz_staff_csrf='))
        ?.split('=')[1];
      const response = await fetch(`/api/v1${path}`, {
        method,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(csrf ? { 'X-CSRF-Token': decodeURIComponent(csrf) } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      return {
        status: response.status,
        body: await response.json().catch(() => null),
      };
    },
    { path, method, body },
  );
}

export const intersects = (a, b) =>
  Boolean(a && b) &&
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

export async function screenshot(page, name, options = {}) {
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/${name}.png`, ...options });
}

export async function publicIds() {
  const center = (await getJson('/centers?pageSize=1')).body.data[0].id;
  const guide = (await getJson('/guide')).body.data?.[0]?.id;
  return { center, guide };
}

export function citizenPaths({ center, guide }) {
  return [
    '/',
    '/request',
    '/chat',
    '/track',
    '/centers',
    `/centers/${center}`,
    '/guide',
    ...(guide ? [`/guide/${guide}`] : []),
    '/donate',
    '/transparency',
    '/offline-requests',
  ];
}
