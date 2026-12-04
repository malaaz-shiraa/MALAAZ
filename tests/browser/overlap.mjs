// The closed floating chat launcher must not cover page content: every
// citizen page, top and bottom of the page, at every release width. Content
// hidden behind the mobile tab bar is ignored (the bar covers it anyway).
import {
  BASE,
  WIDTHS,
  citizenPaths,
  createReport,
  launchBrowser,
  publicIds,
} from './lib.mjs';

const report = createReport('overlap');

function coveredContent() {
  const launcher = document.querySelector('.citizen-chat-launcher');
  if (!launcher) return [];
  const own = launcher.getBoundingClientRect();
  if (!own.width) return [];
  const tabbar = document.querySelector('.mobile-tabbar');
  const tabbarTop =
    tabbar && getComputedStyle(tabbar).display !== 'none'
      ? tabbar.getBoundingClientRect().top
      : Infinity;
  const area = {
    left: own.left,
    right: own.right,
    top: own.top,
    bottom: Math.min(own.bottom, tabbarTop),
  };
  if (area.bottom <= area.top) return [];
  const hits = [];
  const selector =
    'main a, main button, main input, main select, main textarea, main h1, main h2, main h3, main p, main strong, main span, main li, main td, footer a, footer p';
  for (const element of document.querySelectorAll(selector)) {
    if (element.closest('.citizen-chat-widget')) continue;
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const overlapX =
      Math.min(area.right, box.right) - Math.max(area.left, box.left);
    const overlapY =
      Math.min(area.bottom, box.bottom) - Math.max(area.top, box.top);
    const leafOrControl =
      element.children.length === 0 ||
      /^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(element.tagName);
    if (overlapX > 2 && overlapY > 2 && leafOrControl)
      hits.push(
        `${element.tagName}"${(element.innerText || element.value || element.getAttribute('aria-label') || '').trim().slice(0, 24)}"`,
      );
  }
  return [...new Set(hits)].slice(0, 5);
}

async function main() {
  const browser = await launchBrowser();
  const paths = citizenPaths(await publicIds()).filter(
    (path) => path !== '/chat',
  );
  for (const width of WIDTHS) {
    const context = await browser.newContext({
      viewport: { width, height: width < 768 ? 740 : 900 },
      serviceWorkers: 'block',
      locale: 'ar-EG',
    });
    const page = await context.newPage();
    for (const path of paths) {
      await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(300);
      for (const where of ['top', 'bottom']) {
        await page.evaluate(
          (position) =>
            window.scrollTo(
              0,
              position === 'top' ? 0 : document.documentElement.scrollHeight,
            ),
          where,
        );
        await page.waitForTimeout(250);
        const hits = await page.evaluate(coveredContent);
        report.note(
          hits.length === 0,
          `${path} @${width} ${where}: launcher covers nothing${hits.length ? ` (covers ${hits.join(' | ')})` : ''}`,
          { quiet: true },
        );
      }
    }
    await context.close();
  }
  await browser.close();
  report.finish();
}

main().catch((error) => report.abort(error));
