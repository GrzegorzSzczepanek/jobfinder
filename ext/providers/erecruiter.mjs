const API_PATH = '/GetHtml.ashx';
const DEFAULT_MAX_PAGES = 20;
const TENANT_PATTERN = /^([a-z0-9-]+)\.erecruiter\.pl$/;

const ID_ATTRS = {
  offerId: /\bofferId\s*=\s*(['"])(\d+)\1/,
  externalJobOfferId: /\bexternalJobOfferId\s*=\s*(['"])(\d+)\1/,
  externalJobOfferRegionId: /\bexternalJobOfferRegionId\s*=\s*(['"])(\d+)\1/,
  comId: /\bcomId\s*=\s*(['"])(\d+)\1/,
};

const ROW_PATTERN = /<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi;
const CELL_PATTERN = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;

function entryConfig(entry) {
  if (!entry || typeof entry.careers_url !== 'string') return null;
  let parsed;
  try {
    parsed = new URL(entry.careers_url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const tenant = TENANT_PATTERN.exec(parsed.hostname);
  if (!tenant) return null;
  const cfg = parsed.searchParams.get('cfg');
  if (typeof cfg !== 'string' || !/^[0-9a-fA-F]{32}$/.test(cfg)) return null;
  return { origin: `https://${tenant[1]}.erecruiter.pl`, cfg: cfg.toLowerCase() };
}

function detect(entry) {
  const config = entryConfig(entry);
  if (!config) return null;
  return { url: `${config.origin}${API_PATH}?cfg=${config.cfg}&filters=all&grid=all&jsoncallback=cb` };
}

function parseJsonp(text) {
  if (typeof text !== 'string') throw new Error('erecruiter: empty response');
  const trimmed = text.trim();
  if (!trimmed.startsWith('cb(')) throw new Error('erecruiter: malformed JSONP response');
  const start = trimmed.indexOf('(');
  const end = trimmed.lastIndexOf(')');
  if (start < 0 || end <= start) throw new Error('erecruiter: malformed JSONP response');
  let data;
  try {
    data = JSON.parse(trimmed.slice(start + 1, end));
  } catch {
    throw new Error('erecruiter: malformed JSONP payload');
  }
  if (!data || typeof data !== 'object' || typeof data.htm !== 'string') {
    throw new Error('erecruiter: response is missing the htm payload');
  }
  return data.htm;
}

function decodeEntities(text) {
  return text.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|(amp|lt|gt|quot));/g, (match, dec, hex, name) => {
    if (dec !== undefined) return String.fromCodePoint(Number(dec));
    if (hex !== undefined) return String.fromCodePoint(parseInt(hex, 16));
    if (name === 'amp') return '&';
    if (name === 'lt') return '<';
    if (name === 'gt') return '>';
    if (name === 'quot') return '"';
    return match;
  });
}

function cleanCell(value) {
  return decodeEntities(value.replace(/<[^>]*>/g, '')).trim();
}

function cellsOf(inner) {
  const cells = [];
  for (const match of inner.matchAll(CELL_PATTERN)) cells.push(cleanCell(match[1]));
  return cells;
}

function workPlaceIndex(htm) {
  const headings = [...htm.matchAll(/<th\b[^>]*>/gi)];
  return headings.findIndex((match) => /\bname\s*=\s*(['"])skk_col_work_place\1/i.test(match[0]));
}

function totalPages(htm) {
  const match = /<tr\b[^>]*\btp\s*=\s*(['"])(\d+)\1/i.exec(htm);
  return match ? Number(match[2]) : 0;
}

function collect(htm, origin, cfg, company, locationIndex, seen, jobs) {
  for (const match of htm.matchAll(ROW_PATTERN)) {
    const attrs = match[1];
    const ids = {};
    let complete = true;
    for (const [name, pattern] of Object.entries(ID_ATTRS)) {
      const found = pattern.exec(attrs);
      if (!found) {
        complete = false;
        break;
      }
      ids[name] = found[2];
    }
    if (!complete || seen.has(ids.offerId)) continue;

    const cells = cellsOf(match[2]);
    if (cells.length === 0) continue;

    seen.add(ids.offerId);
    const location = locationIndex >= 0 && locationIndex < cells.length
      ? cells[locationIndex]
      : cells[cells.length - 1];
    jobs.push({
      title: cells[0],
      url: `${origin}/Offer.aspx?oid=${ids.offerId}&cfg=${cfg}&ejoId=${ids.externalJobOfferId}`
        + `&ejorId=${ids.externalJobOfferRegionId}&comId=${ids.comId}`,
      company,
      location,
    });
  }
}

function maxPages(entry) {
  const value = entry?.max_pages;
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_MAX_PAGES;
}

async function fetch(entry, ctx) {
  const config = entryConfig(entry);
  const detected = config ? detect(entry) : null;
  if (!detected) throw new Error('erecruiter: untrusted entry');

  const firstHtm = parseJsonp(await ctx.fetchText(detected.url, { redirect: 'error' }));
  const locationIndex = workPlaceIndex(firstHtm);
  const seen = new Set();
  const jobs = [];
  collect(firstHtm, config.origin, config.cfg, entry.name, locationIndex, seen, jobs);

  const lastPage = Math.min(totalPages(firstHtm), maxPages(entry));
  for (let pn = 2; pn <= lastPage; pn += 1) {
    const url = `${config.origin}${API_PATH}?cfg=${config.cfg}&grid=rows&pn=${pn}&jsoncallback=cb`;
    const htm = parseJsonp(await ctx.fetchText(url, { redirect: 'error' }));
    collect(htm, config.origin, config.cfg, entry.name, locationIndex, seen, jobs);
  }

  return jobs;
}

export default { id: 'erecruiter', detect, fetch };
