import { isIP } from 'node:net';
import { pathToFileURL } from 'node:url';

const MAX_FETCHES = 6;

const ATS_DOMAINS = [
  ['traffit.com', 'traffit'],
  ['erecruiter.pl', 'erecruiter'],
  ['recruitee.com', 'recruitee'],
  ['teamtailor.com', 'teamtailor'],
  ['greenhouse.io', 'greenhouse'],
  ['lever.co', 'lever'],
  ['workable.com', 'workable'],
  ['smartrecruiters.com', 'smartrecruiters'],
  ['ashbyhq.com', 'ashby'],
  ['breezy.hr', 'breezy'],
  ['bamboohr.com', 'bamboohr'],
  ['personio.com', 'personio'],
  ['personio.de', 'personio'],
  ['elevato.net', 'elevato'],
  ['peopleforce.io', 'peopleforce'],
  ['recruitify.ai', 'recruitify'],
  ['myworkdayjobs.com', 'workday'],
];

const CAREERS_RE = /kariera|career|praca|jobs|join-?us|dolacz|dołącz/i;

const ANCHOR_RE = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
const HREF_RE = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const ATTR_RE = /\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const LD_RE = /<script\b[^>]*\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/script\s*>/gi;

function isIpLiteral(hostname) {
  const host = hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
  return isIP(host) !== 0;
}

function assertSafeStart(raw) {
  let url;
  try {
    url = new URL(String(raw));
  } catch {
    throw new Error('unsafe start URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('unsafe start URL');
  }
  const host = url.hostname.toLowerCase().replace(/\.+$/, '');
  if (
    host === 'localhost'
    || host.endsWith('.local')
    || host.endsWith('.internal')
    || isIpLiteral(host)
  ) {
    throw new Error('unsafe start URL');
  }
  return url;
}

function isSameSite(baseHost, hostname) {
  const host = hostname.toLowerCase();
  return host === baseHost || host.endsWith('.' + baseHost);
}

function attrValue(match) {
  return match[1] ?? match[2] ?? match[3] ?? '';
}

function collectCareersLinks(pageUrl, html, baseHost, startHref) {
  const seen = new Set();
  const links = [];
  for (const match of html.matchAll(ANCHOR_RE)) {
    const attrs = match[1];
    const hrefMatch = attrs.match(HREF_RE);
    if (!hrefMatch) continue;
    const rawHref = attrValue(hrefMatch);
    if (!rawHref) continue;
    const text = match[2].replace(/<[^>]*>/g, ' ');
    if (!CAREERS_RE.test(rawHref) && !CAREERS_RE.test(text)) continue;
    let resolved;
    try {
      resolved = new URL(rawHref, pageUrl);
    } catch {
      continue;
    }
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
    if (!isSameSite(baseHost, resolved.hostname)) continue;
    resolved.hash = '';
    const href = resolved.href;
    if (href === startHref || seen.has(href)) continue;
    seen.add(href);
    links.push(href);
  }
  return links;
}

function collectAts(pageUrl, html, seen, ats) {
  for (const match of html.matchAll(ATTR_RE)) {
    const raw = attrValue(match);
    if (!raw) continue;
    let resolved;
    try {
      resolved = new URL(raw, pageUrl);
    } catch {
      continue;
    }
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
    const host = resolved.hostname.toLowerCase();
    for (const [domain, vendor] of ATS_DOMAINS) {
      if (host === domain || host.endsWith('.' + domain)) {
        const key = vendor + '|' + host;
        if (!seen.has(key)) {
          seen.add(key);
          ats.push({ vendor, url: resolved.href });
        }
        break;
      }
    }
  }
}

function* walkJson(value) {
  if (Array.isArray(value)) {
    for (const item of value) yield* walkJson(item);
  } else if (value && typeof value === 'object') {
    yield value;
    if ('@graph' in value) yield* walkJson(value['@graph']);
  }
}

function extractLocation(obj) {
  const type = obj.jobLocationType;
  if (type === 'TELECOMMUTE' || (Array.isArray(type) && type.includes('TELECOMMUTE'))) {
    return 'Remote';
  }
  let place = obj.jobLocation;
  if (Array.isArray(place)) place = place[0];
  if (!place || typeof place !== 'object') return '';
  let address = place.address;
  if (Array.isArray(address)) address = address[0];
  if (!address || typeof address !== 'object') address = place;
  const locality = address.addressLocality;
  let country = address.addressCountry;
  if (country && typeof country === 'object') country = country.name;
  const parts = [];
  if (locality) parts.push(String(locality));
  if (country) parts.push(String(country));
  return parts.join(', ');
}

function extractCompany(obj) {
  const org = obj.hiringOrganization;
  if (org && typeof org === 'object' && typeof org.name === 'string') return org.name;
  return '';
}

function collectJobs(pageUrl, html, seen, jobs) {
  for (const match of html.matchAll(LD_RE)) {
    const type = attrValue(match);
    if (type.toLowerCase() !== 'application/ld+json') continue;
    let data;
    try {
      data = JSON.parse(match[4]);
    } catch {
      continue;
    }
    for (const obj of walkJson(data)) {
      const typeValue = obj['@type'];
      const types = Array.isArray(typeValue) ? typeValue : [typeValue];
      if (!types.includes('JobPosting')) continue;
      if (!obj.title) continue;
      let url = pageUrl;
      if (typeof obj.url === 'string' && obj.url) {
        try {
          url = new URL(obj.url, pageUrl).href;
        } catch {
          url = pageUrl;
        }
      }
      const title = String(obj.title);
      const key = url + '\u0000' + title;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push({
        title,
        url,
        location: extractLocation(obj),
        company: extractCompany(obj),
      });
    }
  }
}

export async function findJobs(siteUrl, { fetchText }) {
  const start = assertSafeStart(siteUrl);
  const baseHost = start.hostname.toLowerCase().replace(/^www\./, '');
  const startHref = start.href;

  const careersUrls = [];
  const ats = [];
  const atsSeen = new Set();
  const jobs = [];
  const jobsSeen = new Set();

  let fetches = 0;

  const processPage = (pageUrl, html) => {
    collectAts(pageUrl, html, atsSeen, ats);
    collectJobs(pageUrl, html, jobsSeen, jobs);
  };

  const startHtml = await fetchText(startHref);
  fetches++;

  processPage(startHref, startHtml);

  const links = collectCareersLinks(startHref, startHtml, baseHost, startHref);

  if (links.length > 0) {
    for (const link of links) {
      if (fetches >= MAX_FETCHES) break;
      let html;
      fetches++;
      try {
        html = await fetchText(link);
      } catch {
        continue;
      }
      processPage(link, html);
      careersUrls.push(link);
    }
  } else {
    for (const path of ['/kariera', '/careers']) {
      if (fetches >= MAX_FETCHES) break;
      const target = new URL(path, start).href;
      let html;
      fetches++;
      try {
        html = await fetchText(target);
      } catch {
        continue;
      }
      processPage(target, html);
      careersUrls.push(target);
    }
  }

  return { careersUrls, ats, jobs };
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15000;

async function readCappedBody(res) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const remaining = MAX_BODY_BYTES - total;
    if (remaining <= 0) {
      await reader.cancel();
      break;
    }
    const chunk = value.length > remaining ? value.subarray(0, remaining) : value;
    chunks.push(chunk);
    total += chunk.length;
    if (total >= MAX_BODY_BYTES) {
      await reader.cancel();
      break;
    }
  }
  const buffer = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
  return new TextDecoder().decode(buffer);
}

async function cliFetchText(startUrl) {
  const origin = new URL(startUrl);
  const baseHost = origin.hostname.toLowerCase().replace(/^www\./, '');
  let current = origin.href;

  for (let attempt = 0; attempt < 5; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(current, { redirect: 'manual', signal: controller.signal });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) throw new Error('HTTP ' + res.status);
        const next = new URL(location, current);
        if (!isSameSite(baseHost, next.hostname)) {
          throw new Error('unsafe redirect');
        }
        current = next.href;
        continue;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await readCappedBody(res);
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('too many redirects');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = process.argv[2];
  if (!target) {
    console.error('usage: node find.mjs <url>');
    process.exit(1);
  }
  findJobs(target, { fetchText: cliFetchText })
    .then((result) => {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    })
    .catch((error) => {
      console.error(error.message);
      process.exit(1);
    });
}
