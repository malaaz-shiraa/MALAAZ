// Responsive sweep: every citizen and staff route at every release width, in
// real Chrome against the production build. Checks horizontal overflow, RTL,
// loading completion, the chat launcher and tab bar, the chat panel, the
// donation dropdown, the staff menu and staff dialogs.
import {
  BASE,
  WIDTHS,
  citizenPaths,
  createErrorWatcher,
  createReport,
  intersects,
  launchBrowser,
  publicIds,
  readAccounts,
  screenshot,
  staffLogin,
} from './lib.mjs';

const report = createReport('responsive');
const { note } = report;
const { watch, errors } = createErrorWatcher();
const accounts = readAccounts();
const PLATFORM = 'browser.platform';

const overflow = (page) =>
  page.evaluate(() => {
    const doc = document.documentElement;
    const over = doc.scrollWidth - doc.clientWidth;
    const offenders =
      over > 0
        ? [...document.querySelectorAll('body *')]
            .filter((element) => {
              const box = element.getBoundingClientRect();
              return (
                box.width && (box.right > doc.clientWidth + 1 || box.left < -1)
              );
            })
            .slice(0, 4)
            .map(
              (element) =>
                `${element.tagName}.${String(element.className).slice(0, 30)}`,
            )
        : [];
    return { over, offenders, dir: doc.dir };
  });

const visibleBox = async (locator) =>
  (await locator.count()) && (await locator.first().isVisible())
    ? locator.first().boundingBox()
    : null;

async function citizenChecks(browser, width, height, ids) {
  const context = await browser.newContext({
    viewport: { width, height },
    locale: 'ar-EG',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  watch(page, `@${width}`);
  for (const path of [...citizenPaths(ids), '/no-such-page']) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    const { over, offenders, dir } = await overflow(page);
    note(
      over <= 0,
      `${path} @${width}: overflow ${over}px ${offenders.join(' ')}`,
      { quiet: true },
    );
    note(dir === 'rtl', `${path} @${width}: dir=${dir}`, { quiet: true });
    const loading = await page.locator('[aria-busy=true], .skeleton').count();
    note(
      loading === 0,
      `${path} @${width}: loaded (${loading} placeholders left)`,
      { quiet: true },
    );
    const launcher = await visibleBox(page.locator('.citizen-chat-launcher'));
    const tabs = await page
      .locator('.mobile-tabbar .tabbar-link')
      .evaluateAll((elements) =>
        elements
          .filter((element) => element.offsetParent)
          .map((element) => {
            const box = element.getBoundingClientRect();
            return { x: box.x, y: box.y, width: box.width, height: box.height };
          }),
      );
    note(
      !tabs.some((tab) => intersects(launcher, tab)),
      `${path} @${width}: chat button covers no tab`,
      { quiet: true },
    );
    if (path === '/chat')
      note(
        await page.locator('.citizen-chat-panel').isVisible(),
        `/chat @${width}: opens the chat panel`,
        { quiet: true },
      );
    else if (path !== '/no-such-page')
      note(Boolean(launcher), `${path} @${width}: chat launcher present`, {
        quiet: true,
      });
    if (path === '/' || path === '/donate')
      await screenshot(page, `${path === '/' ? 'home' : 'donate'}-${width}`);
  }

  // Chat widget: a labelled dialog that fits, takes focus, closes with Escape.
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'افتح مساعد ملاذ' }).click();
  const panel = page.locator('.citizen-chat-panel');
  await panel.waitFor();
  await page.locator('#chat-input').waitFor();
  await page.waitForTimeout(400);
  const box = await panel.boundingBox();
  note(
    box.x >= -1 &&
      box.x + box.width <= width + 1 &&
      box.y >= -1 &&
      box.y + box.height <= height + 1,
    `chat panel @${width} fits the viewport (${Math.round(box.width)}x${Math.round(box.height)})`,
    { quiet: true },
  );
  note(
    await page.evaluate(() =>
      document
        .querySelector('.citizen-chat-panel')
        ?.contains(document.activeElement),
    ),
    `chat panel @${width}: focus moves inside`,
    { quiet: true },
  );
  await screenshot(page, `chat-open-${width}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  note(
    !(await panel.isVisible().catch(() => false)),
    `chat panel @${width}: Escape closes`,
    { quiet: true },
  );

  // Donation form: earmarked center dropdown opens inside the viewport.
  await page.goto(`${BASE}/donate`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'التالي' }).click();
  await page.getByRole('button', { name: /^250/ }).click();
  await page.getByRole('button', { name: 'التالي' }).click();
  await page.getByRole('radio', { name: /تبرع مخصص/ }).check();
  await page.getByRole('radio', { name: 'مياه' }).check();
  const trigger = page.locator('button[aria-haspopup=listbox]').first();
  if (await trigger.count()) {
    await trigger.click();
    const list = page.getByRole('listbox');
    await list.waitFor({ timeout: 5000 }).catch(() => {});
    const listBox = await visibleBox(list);
    note(
      Boolean(listBox) &&
        listBox.x >= -1 &&
        listBox.x + listBox.width <= width + 1,
      `donate center dropdown @${width} opens inside the viewport`,
      { quiet: true },
    );
    await page.keyboard.press('Escape');
    note(
      !(await list.isVisible().catch(() => false)),
      `donate center dropdown @${width}: Escape closes`,
      { quiet: true },
    );
  }
  await context.close();
}

async function staffChecks(browser, width, height, state) {
  const context = await browser.newContext({
    viewport: { width, height },
    locale: 'ar-EG',
    serviceWorkers: 'block',
    ...(state.value ? { storageState: state.value } : {}),
  });
  let page;
  if (!state.value) {
    // One login for the whole sweep (the login limit is 5 per 15 minutes).
    page = await staffLogin(context, PLATFORM, accounts[PLATFORM]);
    state.value = await context.storageState();
  } else {
    page = await context.newPage();
    await page.goto(`${BASE}/staff`, { waitUntil: 'networkidle' });
  }
  watch(page, `@${width} staff`);
  const firstRequest = await page.evaluate(
    async () =>
      (
        await (
          await fetch('/api/v1/requests?pageSize=1', { credentials: 'include' })
        ).json()
      ).data[0].id,
  );
  const paths = [
    '/staff',
    '/staff/requests',
    `/staff/requests/${firstRequest}`,
    '/staff/finance',
    '/staff/donations',
    '/staff/organizations',
    '/staff/users',
    '/staff/centers',
  ];
  for (const path of paths) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    const { over, offenders, dir } = await overflow(page);
    note(
      over <= 0,
      `${path} @${width}: overflow ${over}px ${offenders.join(' ')}`,
      { quiet: true },
    );
    note(dir === 'rtl', `${path} @${width}: dir=${dir}`, { quiet: true });
    note(
      (await page.locator('.citizen-chat-launcher').count()) === 0,
      `${path} @${width}: no citizen chatbot on staff pages`,
      { quiet: true },
    );
    note(
      (await page.locator('.mobile-tabbar').count()) === 0,
      `${path} @${width}: no citizen tab bar on staff pages`,
      { quiet: true },
    );
    if (path === '/staff/finance' || path === '/staff/donations')
      await screenshot(page, `staff${path.replace(/\//g, '_')}-${width}`);
  }
  if (width < 1024) {
    await page.getByRole('button', { name: 'فتح القائمة' }).click();
    const nav = page.getByRole('navigation', {
      name: 'التنقل في لوحة العمليات',
    });
    note(await nav.isVisible(), `staff menu @${width}: opens`, { quiet: true });
    note(
      await nav.getByRole('link', { name: 'المالية' }).isVisible(),
      `staff menu @${width}: finance link visible`,
      { quiet: true },
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    note(
      !(await page
        .getByRole('button', { name: 'إغلاق القائمة' })
        .first()
        .isVisible()
        .catch(() => false)),
      `staff menu @${width}: Escape closes`,
      { quiet: true },
    );
  }
  // A request action opens a modal dialog that fits and closes with Escape.
  await page.goto(`${BASE}/staff/requests/${firstRequest}`, {
    waitUntil: 'networkidle',
  });
  const action = page.locator('.action-list button').first();
  if (await action.count()) {
    await action.click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    await page.waitForTimeout(400);
    const box = await dialog.boundingBox();
    note(
      box.x >= -1 && box.x + box.width <= width + 1,
      `staff dialog @${width} fits (${Math.round(box.width)}px)`,
      { quiet: true },
    );
    note(
      await page.evaluate(() =>
        document
          .querySelector('dialog[open]')
          ?.contains(document.activeElement),
      ),
      `staff dialog @${width}: focus inside`,
      { quiet: true },
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    note(
      !(await dialog.isVisible().catch(() => false)),
      `staff dialog @${width}: Escape closes`,
      { quiet: true },
    );
  }
  await context.close();
}

async function main() {
  const browser = await launchBrowser();
  const ids = await publicIds();
  const staffState = { value: null };
  for (const width of WIDTHS) {
    const height = width < 768 ? 800 : 900;
    await citizenChecks(browser, width, height, ids);
    await staffChecks(browser, width, height, staffState);
    console.log(`[responsive] ${width}px done`);
  }
  await browser.close();
  note(errors.length === 0, `console/network errors: ${errors.length}`);
  if (errors.length) console.log([...new Set(errors)].slice(0, 20).join('\n'));
  report.finish();
}

main().catch((error) => report.abort(error));
