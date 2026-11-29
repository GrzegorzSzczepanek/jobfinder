const API_PATH = '/public/job_posts/published';
// Values this long are descriptions, not short facts such as a city or a level.
const MAX_SHORT_FIELD_LENGTH = 40;

const EXCLUDED_FIELDS = new Set([
  'description',
  'requirements',
  'responsibilities',
  'benefits',
  'geolocation',
]);

const MODE_PATTERNS = [
  [/zdaln|remote/i, 'Remote'],
  [/hybryd|hybrid/i, 'Hybrid'],
];

function tenantUrl(entry) {
  try {
    const careersUrl = entry?.careers_url;
    if (typeof careersUrl !== 'string') return null;
    const parsed = new URL(careersUrl);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname.endsWith('.traffit.com')) return null;
    return `https://${parsed.hostname}${API_PATH}`;
  } catch {
    return null;
  }
}

function detect(entry) {
  const url = tenantUrl(entry);
  return url ? { url } : null;
}

function stripHtml(value) {
  return value.replace(/<[^>]*>/g, '').trim();
}

function workMode(values) {
  const modes = [];
  for (const value of values) {
    if (!value || typeof value !== 'object') continue;
    if (EXCLUDED_FIELDS.has(value.field_id)) continue;
    if (typeof value.value !== 'string') continue;
    const text = stripHtml(value.value);
    if (text.length >= MAX_SHORT_FIELD_LENGTH) continue;
    for (const [pattern, label] of MODE_PATTERNS) {
      if (pattern.test(text) && !modes.includes(label)) modes.push(label);
    }
  }
  return modes;
}

function geolocation(values) {
  for (const value of values) {
    if (!value || typeof value !== 'object' || value.field_id !== 'geolocation') continue;
    if (typeof value.value !== 'string') continue;
    try {
      const parsed = JSON.parse(value.value);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function location(values) {
  const parts = [...workMode(values)];
  const geo = geolocation(values);
  if (typeof geo.locality === 'string' && geo.locality.trim()) parts.push(geo.locality.trim());
  if (typeof geo.country === 'string' && geo.country.trim()) parts.push(geo.country.trim());
  return parts.join(', ');
}

function postedAt(validStart) {
  if (typeof validStart !== 'string') return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(validStart);
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  const ms = Date.UTC(year, month - 1, day, hour, minute, second);
  return Number.isFinite(ms) ? ms : undefined;
}

async function fetch(entry, ctx) {
  const url = tenantUrl(entry);
  if (!url) throw new Error('traffit: untrusted URL');

  const response = await ctx.fetchJson(url, { redirect: 'error' });
  if (!Array.isArray(response)) throw new Error('traffit: expected an array response');

  const jobs = [];
  for (const item of response) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const advert = item.advert;
    if (!advert || typeof advert !== 'object') continue;
    if (typeof advert.name !== 'string' || !advert.name) continue;
    if (typeof item.url !== 'string' || !item.url) continue;

    const values = Array.isArray(advert.values) ? advert.values : [];
    const job = {
      title: advert.name,
      url: item.url,
      company: entry.name,
      location: location(values),
    };
    const date = postedAt(item.valid_start);
    if (date !== undefined) job.postedAt = date;
    jobs.push(job);
  }
  return jobs;
}

export default { id: 'traffit', detect, fetch };
