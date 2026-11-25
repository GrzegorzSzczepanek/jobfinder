const DOMAIN = 'peopleforce.io';

function tenantUrl(entry) {
  try {
    const careersUrl = entry?.careers_url;
    if (typeof careersUrl !== 'string') return null;
    const parsed = new URL(careersUrl);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname.endsWith(`.${DOMAIN}`)) return null;
    return `https://${parsed.hostname}/careers.json`;
  } catch {
    return null;
  }
}

function detect(entry) {
  const url = tenantUrl(entry);
  return url ? { url } : null;
}

function vacancyUrl(value, hostname) {
  if (typeof value !== 'string') return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname !== hostname) return null;
    return value;
  } catch {
    return null;
  }
}

function location(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof value.name === 'string') return value.name;
  return '';
}

async function fetch(entry, ctx) {
  const feed = tenantUrl(entry);
  if (!feed) throw new Error('peopleforce: untrusted URL');

  const response = await ctx.fetchJson(feed, { redirect: 'error' });
  if (!Array.isArray(response)) throw new Error('peopleforce: expected an array response');

  const jobs = [];
  for (const item of response) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    if (typeof item.title !== 'string' || !item.title) continue;
    const url = vacancyUrl(item.vacancy_url, new URL(feed).hostname);
    if (!url) continue;

    const job = {
      title: item.title,
      url,
      company: entry.name,
      location: location(item.location),
    };
    if (Number.isFinite(item.created_at)) job.postedAt = item.created_at;
    jobs.push(job);
  }
  return jobs;
}

export default { id: 'peopleforce', detect, fetch };
