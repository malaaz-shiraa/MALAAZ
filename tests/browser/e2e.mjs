// End-to-end workflows in real Chrome against the production build, on the
// throwaway database created by tests/browser/run.sh. Conversation and
// assessment use MALAZ's local providers: nothing is sent to Gemini.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

import {
  BASE,
  CONNINFO,
  createErrorWatcher,
  createReport,
  getJson,
  launchBrowser,
  readAccounts,
  screenshot,
  staffApi,
  staffLogin,
} from './lib.mjs';

const report = createReport('e2e');
const { note } = report;
const accounts = readAccounts();
const marker = `E2E-${randomUUID().slice(0, 8)}`;
// Deliberate probes: the viewer asks for the donor list (403), and the
// partner organization reads and acts on another organization's request
// (404/403). Everything else must succeed.
const { watch, errors } = createErrorWatcher({
  allow: (status, method, url) =>
    (status === 403 && method === 'GET' && url.endsWith('/api/v1/donations')) ||
    ([403, 404].includes(status) &&
      /\/api\/v1\/requests\/[^/?]+(\/reopen)?$/.test(url)),
});

if (!CONNINFO) throw new Error('MALAZ_BROWSER_PG_CONNINFO is required');
const sql = (query) =>
  execFileSync(
    'psql',
    [CONNINFO, '-At', '-v', 'ON_ERROR_STOP=1', '-c', query],
    {
      encoding: 'utf8',
    },
  ).trim();
const countRequests = (fragment) =>
  sql(
    `select count(*) from assistance_requests where request_text like '%${fragment}%'`,
  );

async function newContext(browser, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 800 },
    locale: 'ar-EG',
    serviceWorkers: 'block',
    ...options,
  });
  context.on('page', (page) => watch(page));
  return context;
}

async function trackStatus(context, code) {
  const page = await context.newPage();
  await page.goto(`${BASE}/track`);
  await page.locator('#tracking-code').fill(code);
  await page.getByRole('button', { name: 'متابعة' }).click();
  const heading = page.locator('.tracking-status-copy h2').first();
  await heading.waitFor({ timeout: 10_000 });
  const text = await heading.innerText();
  await page.close();
  return text;
}

async function regularForm(citizen) {
  const page = await citizen.newPage();
  await page.goto(`${BASE}/request`, { waitUntil: 'networkidle' });
  await page
    .locator('#request-text')
    .fill(`${marker} form: محتاجين علاج ضغط لوالدي`);
  await page
    .locator('#center option:nth-child(2)')
    .waitFor({ state: 'attached' });
  const center = await page
    .locator('#center option:nth-child(2)')
    .getAttribute('value');
  await page.locator('#center').selectOption(center);
  await page.getByRole('button', { name: 'إرسال طلب المساعدة' }).click();
  const box = page.locator('.tracking-code').first();
  await box.waitFor({ timeout: 15_000 });
  const code = (await box.innerText()).trim();
  await screenshot(page, 'e2e-form-done');
  note(
    /^MZ-[A-Z0-9-]{4,}$/.test(code),
    `form: request submitted, tracking code shown (${code.length} chars)`,
  );
  note(
    countRequests(`${marker} form:`) === '1',
    'db: form request stored exactly once',
  );
  note(
    (await trackStatus(citizen, code)) === 'طلب جديد',
    'tracking: form request found as "طلب جديد"',
  );
  const unknown = await getJson('/tracking/lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trackingCode: 'MZ-ZZZZ-ZZZZ-ZZZZ' }),
  });
  note(unknown.status === 404, `tracking: unknown code → ${unknown.status}`);
  await page.close();
}

async function chatbot(citizen) {
  const page = await citizen.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'افتح مساعد ملاذ' }).click();
  await page.locator('.citizen-chat-panel').waitFor();
  const composer = page.locator('#chat-input');
  await composer.waitFor();
  await composer.fill(
    `${marker} محتاجين أكل ومية لأسرة من ٥ أفراد بعد ما البيت اتضرر`,
  );
  await composer.press('Enter');
  for (let turn = 0; turn < 10; turn += 1) {
    await page.waitForTimeout(700);
    const submit = page.getByRole('button', { name: 'تأكيد وإرسال الطلب' });
    if (await submit.isVisible().catch(() => false)) {
      await screenshot(page, 'e2e-chat-review');
      await submit.click();
      break;
    }
    const centerButton = page.locator('#chat-center');
    if (await centerButton.isVisible().catch(() => false)) {
      await centerButton.click();
      // An aid center ("مركز شباب …"), owned by the ملاذ organization.
      const option = page
        .getByRole('option')
        .filter({ hasText: 'مركز شباب' })
        .first();
      note(
        await option.isVisible(),
        'chat: center dropdown opens with options',
      );
      await option.click();
      continue;
    }
    const label = await page
      .locator('label[for=chat-input]')
      .innerText()
      .catch(() => '');
    if (/عدد/.test(label)) {
      await composer.fill('5');
      await composer.press('Enter');
      continue;
    }
    const chip = page.locator('[aria-label="ردود مقترحة"] button').first();
    if (await chip.isVisible().catch(() => false)) {
      await chip.click();
      continue;
    }
    await composer.fill('أكل ومية');
    await composer.press('Enter');
  }
  const box = page.locator('.tracking-code').first();
  await box.waitFor({ timeout: 20_000 });
  const code = (await box.innerText()).trim();
  await screenshot(page, 'e2e-chat-done');
  note(
    /^MZ-[A-Z0-9-]{4,}$/.test(code),
    `chat: request submitted, tracking code shown (${code.length} chars)`,
  );
  note(
    (await trackStatus(citizen, code)) === 'طلب جديد',
    'tracking: chatbot request found as "طلب جديد"',
  );
  await page.close();
  const [requestId, centerName] = sql(
    `select r.id || '|' || c.name from assistance_requests r join centers c on c.id = r.center_id where r.request_text like '%${marker} محتاجين%' order by r.created_at desc limit 1`,
  ).split('|');
  note(Boolean(requestId), `db: chatbot request stored at "${centerName}"`);
  note(
    countRequests(`${marker} محتاجين`) === '1',
    'db: exactly one request row for the conversation',
  );
  return { code, requestId, centerName };
}

async function staffDelivery(browser, citizen, chat) {
  const before = (await getJson('/stats/public')).body.data;
  const staff = await newContext(browser, {
    viewport: { width: 1280, height: 900 },
  });
  const op = await staffLogin(
    staff,
    'browser.malaz.operator',
    accounts['browser.malaz.operator'],
  );
  await op.goto(`${BASE}/staff/requests/${chat.requestId}`, {
    waitUntil: 'networkidle',
  });
  await op.getByRole('button', { name: 'قبول ومراجعة' }).click();
  const accept = op.getByRole('dialog');
  note(
    await accept.isVisible(),
    'staff: accept dialog is an accessible dialog',
  );
  await accept.getByRole('button', { name: 'قبول الطلب' }).click();
  const deliverButton = op.getByRole('button', { name: 'تأكيد التسليم' });
  await deliverButton.waitFor();
  await deliverButton.click();
  const deliver = op.getByRole('dialog', { name: 'تأكيد تسليم المساعدة' });
  await deliver.waitFor();
  await op.keyboard.press('Escape');
  note(
    !(await deliver.isVisible()),
    'staff: delivery dialog closes with Escape',
  );
  await deliverButton.click();
  await deliver.getByLabel('المبلغ المصروف (بالجنيه)').fill('321.50');
  await deliver.getByRole('button', { name: 'تأكيد التسليم' }).click();
  await deliver.waitFor({ state: 'hidden' });
  await op.waitForTimeout(800);
  const history = await op.locator('section.detail-card-history').innerText();
  note(
    /قيد المراجعة/.test(history) && /تم التسليم/.test(history),
    'staff: history shows review and delivery',
  );
  await screenshot(op, 'e2e-delivered', { fullPage: true });
  note(
    sql(
      `select amount_spent::text from assistance_requests where id = '${chat.requestId}'`,
    ) === '321.50',
    'db: amount_spent = 321.50',
  );
  note(
    Number(
      sql(
        `select count(*) from request_status_history where request_id = '${chat.requestId}'`,
      ),
    ) >= 2,
    'db: status history rows written',
  );
  note(
    (await trackStatus(citizen, chat.code)) === 'تم التسليم',
    'tracking: citizen sees "تم التسليم"',
  );
  const after = (await getJson('/stats/public')).body.data;
  note(
    Math.round((after.totals.expenses - before.totals.expenses) * 100) ===
      32150,
    `stats: expenses +321.50 (${before.totals.expenses} → ${after.totals.expenses})`,
  );
  note(
    after.totals.deliveredRequests === before.totals.deliveredRequests + 1,
    'stats: delivered requests +1',
  );
  const finance = (await staffApi(op, '/dashboard/finance')).body.data;
  note(
    finance.donationsBasis === 'donations_earmarked_to_own_centers',
    'finance: operator gets organization scope',
  );
  note(
    finance.expenses.byCenter.some((row) => row.centerName === chat.centerName),
    'finance: delivered center appears in operator finance',
  );
  return staff;
}

async function donation(citizen, chat) {
  const stats0 = (await getJson('/stats/public')).body.data;
  const short0 = (await getJson('/stats/shortages')).body.data;
  const body = JSON.stringify({
    amount: 250,
    channel: 'bank_transfer',
    donor_type: 'individual',
    donor_name: null,
    country: 'مصر',
    earmark_need_type: 'medical',
    earmark_center_id: null,
    in_kind_description: null,
  });
  const init = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body,
  };
  const [first, second] = await Promise.all([
    getJson('/donations', init),
    getJson('/donations', init),
  ]);
  const retry = await getJson('/donations', init);
  const statuses = [first.status, second.status].sort().join(',');
  note(
    statuses === '200,201' &&
      retry.status === 200 &&
      retry.headers.get('idempotency-replayed') === 'true',
    `donation: concurrent + retry with one key → ${statuses},${retry.status} (replayed)`,
  );
  note(
    first.body.data.id === second.body.data.id &&
      second.body.data.id === retry.body.data.id,
    'donation: one donation id for every attempt',
  );
  const mismatch = await getJson('/donations', {
    ...init,
    body: body.replace('250', '260'),
  });
  note(
    mismatch.status === 409,
    `donation: same key, different body → ${mismatch.status}`,
  );
  const stats1 = (await getJson('/stats/public')).body.data;
  const short1 = (await getJson('/stats/shortages')).body.data;
  const medical = (data) =>
    data.needTypes.find((row) => row.needType === 'medical');
  note(
    stats1.totals.donationCount === stats0.totals.donationCount + 1 &&
      Math.round((stats1.totals.incoming - stats0.totals.incoming) * 100) ===
        25000,
    'stats: one donation, +250 incoming',
  );
  note(
    Math.round(
      (medical(short1).earmarkedIncoming - medical(short0).earmarkedIncoming) *
        100,
    ) === 25000,
    'shortages: medical earmarked +250',
  );

  const page = await citizen.newPage();
  await page.goto(`${BASE}/transparency`, { waitUntil: 'networkidle' });
  await page.getByText('البنود ناقصة التمويل').waitFor();
  const text = await page.locator('main').innerText();
  const shown = stats1.totals.incoming.toLocaleString('en-US');
  note(
    text.includes(shown) ||
      text.includes(stats1.totals.incoming.toLocaleString('ar-EG')),
    `transparency: shows updated incoming ${shown}`,
  );
  note(
    !text.includes(chat.code) && !text.includes(marker),
    'transparency: no tracking code or request text',
  );
  note(
    !/donorName|donor_name|requestText|trackingCode/.test(
      JSON.stringify(stats1),
    ),
    'transparency API: no donor or request fields',
  );
  await page.close();
}

async function isolation(browser, chat) {
  const viewerContext = await newContext(browser, {
    viewport: { width: 1280, height: 900 },
  });
  const viewer = await staffLogin(
    viewerContext,
    'browser.malaz.viewer',
    accounts['browser.malaz.viewer'],
  );
  note(
    (await staffApi(viewer, `/requests/${chat.requestId}`)).status === 200,
    'viewer: can read own-organization request',
  );
  const reopen = await staffApi(viewer, `/requests/${chat.requestId}/reopen`, {
    method: 'POST',
    body: { reason: 'e2e' },
  });
  note(
    reopen.status === 403,
    `viewer: cannot change status (${reopen.status})`,
  );
  await viewer.goto(`${BASE}/staff/requests/${chat.requestId}`, {
    waitUntil: 'networkidle',
  });
  note(
    (await viewer
      .getByRole('button', { name: /إعادة الفتح|قبول ومراجعة|تأكيد التسليم/ })
      .count()) === 0,
    'viewer: no action buttons in the UI',
  );
  note(
    (await staffApi(viewer, '/donations')).status === 403,
    'viewer: donor list forbidden',
  );
  await viewer.goto(`${BASE}/staff/donations`, { waitUntil: 'networkidle' });
  note(
    (await viewer.locator('main').innerText()).includes('غير مصرح'),
    'viewer: /staff/donations shows access denied',
  );
  await viewerContext.close();

  const partnerContext = await newContext(browser, {
    viewport: { width: 1280, height: 900 },
  });
  const partner = await staffLogin(
    partnerContext,
    'browser.partner.admin',
    accounts['browser.partner.admin'],
  );
  const read = await staffApi(partner, `/requests/${chat.requestId}`);
  note(
    read.status === 404 || read.status === 403,
    `partner: other organization's request hidden (${read.status})`,
  );
  const list = await staffApi(partner, '/requests?pageSize=100');
  note(
    list.status === 200 &&
      !list.body.data.some((row) => row.id === chat.requestId),
    'partner: request absent from the list',
  );
  const finance = (await staffApi(partner, '/dashboard/finance')).body.data;
  note(
    !finance.expenses.byCenter.some(
      (row) => row.centerName === chat.centerName,
    ) && finance.donationsBasis === 'donations_earmarked_to_own_centers',
    'partner: finance excludes other organizations',
  );
  const act = await staffApi(partner, `/requests/${chat.requestId}/reopen`, {
    method: 'POST',
    body: { reason: 'e2e' },
  });
  note(
    act.status === 404 || act.status === 403,
    `partner: cannot act on another organization's request (${act.status})`,
  );
  await partnerContext.close();

  const platformContext = await newContext(browser, {
    viewport: { width: 1280, height: 900 },
  });
  const platform = await staffLogin(
    platformContext,
    'browser.platform',
    accounts['browser.platform'],
  );
  const donors = await staffApi(platform, '/donations?pageSize=1');
  note(donors.status === 200, 'platform admin: donor list available');
  const platformFinance = (await staffApi(platform, '/dashboard/finance')).body
    .data;
  note(
    platformFinance.donationsBasis !== 'donations_earmarked_to_own_centers',
    `platform admin: platform-wide finance (${platformFinance.donationsBasis})`,
  );
  await platformContext.close();

  const anonymous = await getJson('/dashboard/finance');
  note(
    anonymous.status === 401,
    `anonymous: staff finance → ${anonymous.status}`,
  );
}

async function offlineSync(browser, staff, chat) {
  // Service workers allowed in this context.
  const context = await browser.newContext({
    viewport: { width: 390, height: 800 },
    locale: 'ar-EG',
  });
  context.on('page', (page) => watch(page));
  const page = await context.newPage();
  await page.goto(`${BASE}/request`, { waitUntil: 'networkidle' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'networkidle' });
  await page
    .locator('#center option:nth-child(2)')
    .waitFor({ state: 'attached' });
  await context.setOffline(true);
  await page.waitForTimeout(500);
  await page
    .locator('#request-text')
    .fill(`${marker} offline: محتاجين بطاطين لأسرة`);
  const center = await page
    .locator('#center option:nth-child(2)')
    .getAttribute('value');
  await page.locator('#center').selectOption(center);
  await page.getByRole('button', { name: 'حفظ الطلب على الجهاز' }).click();
  await page.getByText('محفوظ على هذا الجهاز').waitFor();
  note(
    countRequests(`${marker} offline:`) === '0',
    'offline: nothing sent while offline',
  );
  await screenshot(page, 'e2e-offline-saved', { fullPage: true });
  await context.setOffline(false);
  await page.goto(`${BASE}/offline-requests`, { waitUntil: 'networkidle' });
  const box = page.locator('.tracking-code').first();
  await box.waitFor({ timeout: 20_000 });
  const code = (await box.innerText()).trim();
  note(
    countRequests(`${marker} offline:`) === '1',
    'offline: synchronized exactly once after reconnecting',
  );
  note(
    (await trackStatus(context, code)) === 'طلب جديد',
    'offline: tracking works for the synchronized request',
  );

  // Visit private screens with the service worker active, then inspect every cache.
  for (const path of ['/donate', '/transparency', '/track'])
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  await context.addCookies((await staff.storageState()).cookies);
  for (const path of [
    '/staff',
    '/staff/finance',
    `/staff/requests/${chat.requestId}`,
  ])
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  const cached = await page.evaluate(async () => {
    const entries = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const url = new URL(request.url);
        entries.push(`${name} ${url.pathname}${url.search}`);
      }
    }
    return entries;
  });
  const apiCached = cached.filter((entry) => entry.includes('/api/'));
  const privateCached = apiCached.filter(
    (entry) =>
      !/ \/api\/v1\/(guide|centers)(\/[A-Za-z0-9_-]+)?(\?|$)/.test(entry),
  );
  note(
    privateCached.length === 0,
    `service worker: no private API response cached (${apiCached.length} public entries; private: ${privateCached.join(' ') || 'none'})`,
  );
  note(
    !cached.some((entry) => /Staff/.test(entry)),
    'service worker: staff chunks are not precached',
  );
  await context.close();
}

async function main() {
  const browser = await launchBrowser();
  const citizen = await newContext(browser);
  await regularForm(citizen);
  const chat = await chatbot(citizen);
  const staff = await staffDelivery(browser, citizen, chat);
  await donation(citizen, chat);
  await isolation(browser, chat);
  await offlineSync(browser, staff, chat);
  await browser.close();
  note(errors.length === 0, `console/network errors: ${errors.length}`);
  if (errors.length) console.log(errors.slice(0, 20).join('\n'));
  report.finish();
}

main().catch((error) => report.abort(error));
