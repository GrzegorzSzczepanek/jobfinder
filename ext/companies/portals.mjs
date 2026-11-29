const GENERIC_SUBDOMAINS = new Set(['www', 'app', 'cdn']);

function unquote(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed[0] === '"' && trimmed[trimmed.length - 1] === '"') {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

function normalizeUrl(value) {
  return unquote(value).trim().toLowerCase().replace(/\/+$/, '');
}

function validateBoard(board) {
  if (!board || typeof board !== 'object') {
    throw new Error('invalid board: expected an object');
  }
  const { name, careers_url: careersUrl, provider } = board;
  if (typeof name !== 'string' || name.length === 0 || /[\r\n]/.test(name)) {
    throw new Error('invalid board: name must be a non-empty single-line string');
  }
  if (typeof careersUrl !== 'string' || !/^https:\/\/\S+$/.test(careersUrl) || careersUrl.includes('"')) {
    throw new Error('invalid board: careers_url must be an https url without whitespace or quotes');
  }
  if (provider !== undefined && (typeof provider !== 'string' || !/^[a-z0-9-]+$/.test(provider))) {
    throw new Error('invalid board: provider must match ^[a-z0-9-]+$');
  }
}

export function mergeBoards(yamlText, boards) {
  const text = String(yamlText);
  for (const board of boards) {
    validateBoard(board);
  }

  const sectionMatch = /^tracked_companies:[ \t]*$/m.exec(text);
  if (!sectionMatch) {
    throw new Error('missing tracked_companies: section');
  }

  const usedUrls = new Set();
  const usedNames = new Set();
  for (const line of text.split('\n')) {
    const urlMatch = /^\s*careers_url:\s*(.*?)\s*$/.exec(line);
    if (urlMatch) {
      usedUrls.add(normalizeUrl(urlMatch[1]));
    }
    const nameMatch = /^\s*-\s*name:\s*(.*?)\s*$/.exec(line);
    if (nameMatch) {
      usedNames.add(unquote(nameMatch[1]).toLowerCase());
    }
  }

  const entries = [];
  for (const board of boards) {
    const urlKey = normalizeUrl(board.careers_url);
    if (usedUrls.has(urlKey)) {
      continue;
    }
    usedUrls.add(urlKey);

    let finalName = board.name;
    if (usedNames.has(finalName.toLowerCase())) {
      let counter = 2;
      while (usedNames.has(`${board.name} (${counter})`.toLowerCase())) {
        counter += 1;
      }
      finalName = `${board.name} (${counter})`;
    }
    usedNames.add(finalName.toLowerCase());

    let entry = `  - name: ${JSON.stringify(finalName)}\n    careers_url: ${JSON.stringify(board.careers_url)}\n`;
    if (board.provider !== undefined) {
      entry += `    provider: ${board.provider}\n`;
    }
    entry += '    enabled: true\n';
    entries.push(entry);
  }

  if (entries.length === 0) {
    return { text, added: 0 };
  }

  const block = `${entries.join('')}\n`;
  const lineEnd = text.indexOf('\n', sectionMatch.index);
  const insertAt = lineEnd === -1 ? text.length : lineEnd + 1;
  const separator = lineEnd === -1 ? '\n' : '';
  const result = text.slice(0, insertAt) + separator + block + text.slice(insertAt);
  return { text: result, added: entries.length };
}

function parseHttpsUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url).replace(/&amp;/g, '&'));
  } catch {
    return null;
  }
  return parsed.protocol === 'https:' ? parsed : null;
}

function subdomainOf(hostname, domain) {
  if (hostname === domain) {
    return '';
  }
  if (!hostname.endsWith(`.${domain}`)) {
    return null;
  }
  return hostname.slice(0, -(domain.length + 1));
}

function boardSubdomain(hostname, domain) {
  const subdomain = subdomainOf(hostname, domain);
  if (!subdomain || GENERIC_SUBDOMAINS.has(subdomain)) {
    return null;
  }
  return subdomain;
}

function firstSegment(pathname) {
  return pathname.split('/').filter(Boolean)[0] ?? null;
}

function hostFromUtm(value) {
  if (typeof value !== 'string' || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(value)) {
    return null;
  }
  return value.toLowerCase();
}

export const boardHandlers = {
  traffit(parsed, hostname) {
    const subdomain = boardSubdomain(hostname, 'traffit.com');
    return subdomain ? `https://${subdomain}.traffit.com/career` : null;
  },

  recruitee(parsed, hostname) {
    const subdomain = boardSubdomain(hostname, 'recruitee.com');
    return subdomain ? `https://${subdomain}.recruitee.com` : null;
  },

  teamtailor(parsed, hostname) {
    const subdomain = subdomainOf(hostname, 'teamtailor.com');
    if (subdomain === null) {
      return null;
    }
    if (subdomain && !GENERIC_SUBDOMAINS.has(subdomain)) {
      return `https://${subdomain}.teamtailor.com`;
    }
    const customHost = hostFromUtm(parsed.searchParams.get('utm_content'));
    return customHost ? `https://${customHost}` : null;
  },

  peopleforce(parsed, hostname) {
    const subdomain = boardSubdomain(hostname, 'peopleforce.io');
    if (!subdomain || !/^\/careers(?:\/|$)/i.test(parsed.pathname)) {
      return null;
    }
    return `https://${subdomain}.peopleforce.io/careers`;
  },

  erecruiter(parsed, hostname) {
    const subdomain = boardSubdomain(hostname, 'erecruiter.pl');
    if (!subdomain || !/^[a-z0-9-]+$/.test(subdomain) || !['/offer.aspx', '/code.ashx'].includes(parsed.pathname.toLowerCase())) {
      return null;
    }
    const cfg = parsed.searchParams.get('cfg');
    if (!cfg || !/^[0-9a-f]{32}$/i.test(cfg)) {
      return null;
    }
    return `https://${subdomain}.erecruiter.pl/Code.ashx?cfg=${cfg.toLowerCase()}`;
  },

  workday(parsed, hostname) {
    const match = /^(.+)\.wd\d+\.myworkdayjobs\.com$/i.exec(hostname);
    if (!match || !match[1] || GENERIC_SUBDOMAINS.has(match[1])) {
      return null;
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length > 0 && /^[a-z]{2}(?:-[a-z]{2})?$/i.test(segments[0])) {
      segments.shift();
    }
    return segments.length > 0 ? `https://${hostname}/${segments[0]}` : null;
  },

  greenhouse(parsed, hostname) {
    const subdomain = subdomainOf(hostname, 'greenhouse.io');
    if (!subdomain || GENERIC_SUBDOMAINS.has(subdomain)) {
      return null;
    }
    let token = parsed.searchParams.get('for');
    if (!token) {
      const segment = firstSegment(parsed.pathname);
      if (segment && segment.toLowerCase() !== 'embed') {
        token = segment;
      }
    }
    if (!token || !/^[a-z0-9][a-z0-9_-]*$/i.test(token)) {
      return null;
    }
    return `https://job-boards.greenhouse.io/${token}`;
  },

  lever(parsed, hostname) {
    const subdomain = boardSubdomain(hostname, 'lever.co');
    const segment = firstSegment(parsed.pathname);
    return subdomain && segment ? `https://jobs.lever.co/${segment}` : null;
  },

  ashby(parsed, hostname) {
    const subdomain = boardSubdomain(hostname, 'ashbyhq.com');
    const segment = firstSegment(parsed.pathname);
    return subdomain && segment ? `https://jobs.ashbyhq.com/${segment}` : null;
  },

  workable(parsed, hostname) {
    const subdomain = boardSubdomain(hostname, 'workable.com');
    const segment = firstSegment(parsed.pathname);
    return subdomain && segment ? `https://apply.workable.com/${segment}` : null;
  },

  smartrecruiters(parsed, hostname) {
    const subdomain = boardSubdomain(hostname, 'smartrecruiters.com');
    const segment = firstSegment(parsed.pathname);
    return subdomain && segment ? `https://careers.smartrecruiters.com/${segment}` : null;
  },

  personio(parsed, hostname) {
    if (!/^[a-z0-9-]+\.jobs\.personio\.(?:de|com)$/i.test(hostname)) {
      return null;
    }
    return `https://${hostname}`;
  },

  breezy(parsed, hostname) {
    const subdomain = boardSubdomain(hostname, 'breezy.hr');
    return subdomain ? `https://${subdomain}.breezy.hr` : null;
  },
};

export function boardFromAts(vendor, url) {
  const handler = boardHandlers[vendor];
  if (!handler) {
    return null;
  }
  const parsed = parseHttpsUrl(url);
  if (!parsed) {
    return null;
  }
  return handler(parsed, parsed.hostname.toLowerCase());
}
