// career-ops provider for company career pages without a known recruitment system:
// renders the page in headless Chromium and keeps the links that name a job.
// Explicit only (`provider: careers-page`); the scanner applies its own title filter and dedup.
import { isIP } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { extractJobLinks } from '../careers/links.mjs';

const MAX_PARALLEL = 3;
const NAVIGATION_MS = 20_000;
const IDLE_WAIT_MS = 6000;
const MAX_FRAMES = 6;
const MAX_LINKS_PER_FRAME = 600;
const DEFAULT_PLAYWRIGHT = '../../career-ops/node_modules/playwright/index.mjs';

/** Playwright lives in the career-ops checkout; JOBFINDER_CORE points to it when it is not the default. */
export function playwrightPath(env = process.env) {
  return env.JOBFINDER_CORE ? join(env.JOBFINDER_CORE, 'node_modules/playwright/index.mjs') : DEFAULT_PLAYWRIGHT;
}

export function allowedUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  const host = url.hostname.toLowerCase().replace(/\.+$/, '').replace(/^\[|\]$/g, '');
  return host.includes('.') && !isIP(host) && !/(^|\.)(localhost|local|internal)$/.test(host);
}

let active = 0;
const waiting = [];

async function limited(task) {
  while (active >= MAX_PARALLEL) await new Promise((resolve) => waiting.push(resolve));
  active += 1;
  try {
    return await task();
  } finally {
    active -= 1;
    waiting.shift()?.();
  }
}

export async function renderLinks(pageUrl) {
  const path = playwrightPath();
  const specifier = path.startsWith('.') ? path : pathToFileURL(path).href;
  const { chromium } = await import(specifier).catch((e) => {
    throw new Error(`careers-page: cannot load Playwright from ${path}: ${e.message}`);
  });
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block' });
    // The page is untrusted: it may not reach this machine or the local network by name or address.
    await context.route('**/*', (route) => {
      const request = route.request();
      const heavy = ['image', 'media', 'font'].includes(request.resourceType());
      return heavy || !allowedUrl(request.url()) ? route.abort() : route.continue();
    });
    const page = await context.newPage();
    await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: NAVIGATION_MS });
    await page.waitForLoadState('networkidle', { timeout: IDLE_WAIT_MS }).catch(() => {});
    const links = [];
    for (const frame of page.frames().slice(0, MAX_FRAMES)) {
      const found = await frame
        .$$eval('a[href]', (as) => as.slice(0, MAX_LINKS_PER_FRAME).map((a) => ({ href: a.href, text: a.innerText })))
        .catch(() => []);
      links.push(...found);
    }
    return links;
  } finally {
    await browser.close();
  }
}

export default {
  id: 'careers-page',
  detect: () => null,
  async fetch(entry, ctx) {
    const url = entry?.careers_url;
    if (typeof url !== 'string' || !allowedUrl(url)) throw new Error('careers-page: unsafe or missing careers_url');
    const render = ctx?.renderLinks ?? renderLinks;
    const links = await limited(() => render(url));
    return extractJobLinks(url, links).map((job) => ({ ...job, company: entry.name, location: entry.location || '' }));
  },
};
