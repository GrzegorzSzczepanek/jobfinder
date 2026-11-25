const ROLE_WORDS = [
  'developer',
  'engineer',
  'programmer',
  'programista',
  'programistka',
  'scientist',
  'analyst',
  'analityk',
  'intern',
  'internship',
  'staż',
  'stażysta',
  'praktykant',
  'praktyki',
  'specialist',
  'specjalista',
  'tester',
  'designer',
  'administrator',
  'consultant',
  'konsultant',
  'inżynier',
  'architect',
  'manager',
  'devops',
];

const ROLE_RE = new RegExp(`(?<!\\p{L})(?:${ROLE_WORDS.join('|')})(?!\\p{L})`, 'iu');

const RECRUITMENT_HOSTS = [
  'traffit.com',
  'erecruiter.pl',
  'recruitee.com',
  'teamtailor.com',
  'greenhouse.io',
  'lever.co',
  'workable.com',
  'smartrecruiters.com',
  'ashbyhq.com',
  'breezy.hr',
  'bamboohr.com',
  'personio.com',
  'personio.de',
  'elevato.net',
  'peopleforce.io',
  'recruitify.ai',
  'myworkdayjobs.com',
];

const MARKETING_PATHS = [
  '/blog',
  '/services',
  '/uslugi',
  '/case-study',
  '/case-studies',
  '/news',
];

const MAX_TEXT_LENGTH = 100;

function normalizeHost(hostname) {
  return hostname.toLowerCase().replace(/\.+$/, '').replace(/^www\./, '');
}

function isRecruitmentHost(host) {
  return RECRUITMENT_HOSTS.some((domain) => host === domain || host.endsWith('.' + domain));
}

function isMarketing(text, pathname) {
  const lower = text.toLowerCase();
  if (lower.startsWith('hire')) return true;
  if (lower.includes('services')) return true;
  if (lower.includes('?')) return true;
  if (lower.includes('how ') || lower.includes('jak ')) return true;
  const path = pathname.toLowerCase();
  return MARKETING_PATHS.some((p) => path.includes(p));
}

export function extractJobLinks(pageUrl, links) {
  const out = [];
  const seen = new Set();

  let page;
  try {
    page = new URL(pageUrl);
  } catch {
    return out;
  }
  const pageHost = normalizeHost(page.hostname);

  if (!Array.isArray(links)) return out;

  for (const link of links) {
    if (!link || typeof link !== 'object') continue;
    const href = link.href;
    const rawText = link.text;
    if (typeof href !== 'string' || !href.trim() || typeof rawText !== 'string') continue;

    const text = rawText.replace(/\s+/g, ' ').trim();
    if (text.length === 0 || text.length > MAX_TEXT_LENGTH) continue;
    if (!ROLE_RE.test(text)) continue;

    let resolved;
    try {
      resolved = new URL(href, pageUrl);
    } catch {
      continue;
    }
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;

    const host = normalizeHost(resolved.hostname);
    const sameSite = host === pageHost || host.endsWith('.' + pageHost);
    if (!sameSite && !isRecruitmentHost(host)) continue;

    const otherHost = host !== pageHost;
    const segments = resolved.pathname.split('/').filter(Boolean);
    if (!otherHost && segments.length < 2) continue;

    if (isMarketing(text, resolved.pathname)) continue;

    resolved.hash = '';
    const url = resolved.href;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ title: text, url });
  }

  return out;
}
