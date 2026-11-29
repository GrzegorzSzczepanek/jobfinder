export const LEVELS = ['intern', 'junior', 'mid', 'senior'];
export const MAX_ABOUT = 5000;

const CONTROL = /[\u0000-\u001f\u007f]/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const MAX_SINGLE_LINE = 200;
const MIN_YEARS = 0;
const MAX_YEARS = 60;
const STRETCH_YEARS = 1;
const MAX_LOCALE_FIELD = 40;
const DEFAULT_TIMEZONE = 'Europe/Warsaw';
const DEFAULT_CURRENCY = 'PLN';

const LEVEL_NEGATIVES = {
  senior: ['word:Senior', 'word:Sr', 'word:Lead', 'Principal', 'word:Staff', 'Head of', 'Director', 'Architect', 'Starszy', 'Starsza', 'word:Lider'],
  junior: ['Junior'],
  intern: ['word:Intern', 'word:Interns', 'Internship', 'Praktyk', 'word:Staż'],
};

function singleLine(value, field) {
  const text = value === undefined || value === null ? '' : String(value);
  if (CONTROL.test(text)) {
    throw new Error(`${field} must be a single line`);
  }
  if (text.length > MAX_SINGLE_LINE) {
    throw new Error(`${field} must be at most ${MAX_SINGLE_LINE} characters`);
  }
  return text.trim();
}

function optionalField(value, field, fallback) {
  const text = singleLine(value, field);
  if (!text) {
    return fallback;
  }
  if (text.length > MAX_LOCALE_FIELD) {
    throw new Error(`${field} must be at most ${MAX_LOCALE_FIELD} characters`);
  }
  return text;
}

function parseList(value) {
  const text = value === undefined || value === null ? '' : String(value);
  const out = [];
  for (const part of text.split(/[\n,]/)) {
    const item = part.trim();
    if (item && !out.includes(item)) {
      out.push(item);
    }
  }
  return out;
}

function parseYears(value) {
  if (value === undefined || value === null) {
    return undefined;
  }
  const text = String(value).trim();
  if (text === '') {
    return undefined;
  }
  const years = Number(text);
  if (!Number.isFinite(years) || years < MIN_YEARS || years > MAX_YEARS) {
    throw new Error(`years_of_experience must be a number between ${MIN_YEARS} and ${MAX_YEARS}`);
  }
  return years;
}

function dedupe(values) {
  const out = [];
  for (const value of values) {
    if (!out.includes(value)) {
      out.push(value);
    }
  }
  return out;
}

export function buildAnswers(form) {
  if (!form || typeof form !== 'object' || Array.isArray(form)) {
    throw new Error('full_name is required');
  }

  const fullName = singleLine(form.full_name, 'full_name');
  if (!fullName) {
    throw new Error('full_name is required');
  }
  const email = singleLine(form.email, 'email');
  if (!EMAIL.test(email)) {
    throw new Error('email is not valid');
  }
  const city = singleLine(form.city, 'city');
  if (!city) {
    throw new Error('city is required');
  }
  const country = singleLine(form.country, 'country');
  if (!country) {
    throw new Error('country is required');
  }
  const phone = singleLine(form.phone, 'phone');
  const linkedin = singleLine(form.linkedin, 'linkedin');
  const github = singleLine(form.github, 'github');
  const salary = singleLine(form.salary, 'salary');
  const timezone = optionalField(form.timezone, 'timezone', DEFAULT_TIMEZONE);
  const currency = optionalField(form.currency, 'currency', DEFAULT_CURRENCY);
  const years = parseYears(form.years_of_experience);

  const roles = parseList(form.roles);
  if (roles.length === 0) {
    throw new Error('roles must include at least one role');
  }
  if (!Array.isArray(form.levels) || form.levels.length === 0 || !form.levels.every((level) => LEVELS.includes(level))) {
    throw new Error('levels must include at least one of intern, junior, mid, senior');
  }
  const pickedLevels = LEVELS.filter((level) => form.levels.includes(level));

  const about = form.about === undefined || form.about === null ? '' : String(form.about);
  if (about.length > MAX_ABOUT) {
    throw new Error(`about must be at most ${MAX_ABOUT} characters`);
  }

  const keywords = parseList(form.keywords);
  const excluded = parseList(form.excluded);
  const cities = parseList(form.cities);

  const negative = dedupe([
    ...excluded,
    ...LEVELS.filter((level) => !pickedLevels.includes(level)).flatMap((level) => LEVEL_NEGATIVES[level] ?? []),
  ]);

  const candidate = {
    full_name: fullName,
    email,
    location: `${city}, ${country}`,
    phone,
    linkedin,
    github,
  };
  if (years !== undefined) {
    candidate.years_of_experience = years;
  }

  const portals = {
    positive: dedupe([...roles, ...keywords]),
    negative,
    countries: [],
    cities: cities.length ? cities : [city],
  };
  if (years !== undefined) {
    portals.experience_filter = { stretch_years: STRETCH_YEARS };
  }

  return {
    candidate,
    target_roles: roles,
    compensation: { target_range: salary || 'negotiable', currency },
    location: {
      country,
      city,
      timezone,
      authorized_in: dedupe([country, 'European Union']),
      needs_sponsorship: false,
    },
    spend_tier: 'standard',
    archetypes: roles.map((name) => ({ name, level: pickedLevels.join('/'), fit: 'primary' })),
    narrative: { headline: roles[0], exit_story: about },
    portals,
  };
}

function locationBlock(cities, remote) {
  const lines = ['location_filter:'];
  if (cities.length) {
    lines.push('  always_allow:');
    for (const city of cities) {
      lines.push(`    - ${JSON.stringify(city)}`);
    }
  }
  if (cities.length || remote) {
    lines.push('  allow:');
    for (const city of cities) {
      lines.push(`    - ${JSON.stringify(city)}`);
    }
    if (remote) {
      lines.push('    - "Remote"', '    - "Zdalnie"', '    - "Zdalna"');
    }
  } else {
    lines.push('  allow: []');
  }
  return lines;
}

function negativeValue(line) {
  const match = /^ {4}- (.*?)\s*$/.exec(line);
  if (!match) {
    return undefined;
  }
  let value = match[1];
  if (value.length >= 2 && value[0] === '"' && value[value.length - 1] === '"') {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.length >= 2 && value[0] === "'" && value[value.length - 1] === "'") {
    return value.slice(1, -1);
  }
  return value;
}

function dropTitleNegatives(lines, levels) {
  const drop = new Set();
  for (const level of ['junior', 'intern']) {
    if (levels.includes(level)) {
      for (const keyword of LEVEL_NEGATIVES[level]) {
        drop.add(keyword);
      }
    }
  }
  if (drop.size === 0) {
    return lines;
  }

  const out = [];
  let inTitle = false;
  let inNegative = false;
  for (const line of lines) {
    if (/^title_filter:[ \t]*$/.test(line)) {
      inTitle = true;
      inNegative = false;
      out.push(line);
      continue;
    }
    if (inTitle && /^\S/.test(line)) {
      inTitle = false;
      inNegative = false;
    }
    if (inTitle) {
      if (/^ {2}\S/.test(line)) {
        inNegative = /^ {2}negative:[ \t]*$/.test(line);
      } else if (inNegative) {
        const value = negativeValue(line);
        if (value !== undefined && drop.has(value)) {
          continue;
        }
      }
    }
    out.push(line);
  }
  return out;
}

export function tunePortals(yamlText, { cities = [], remote = false, levels = [] } = {}) {
  const lines = String(yamlText).split('\n');
  const start = lines.findIndex((line) => /^location_filter:[ \t]*$/.test(line));
  if (start === -1) {
    throw new Error('missing location_filter: section');
  }
  let end = start + 1;
  while (end < lines.length && !/^[A-Za-z_][\w-]*:/.test(lines[end])) {
    end++;
  }

  const rebuilt = [
    ...lines.slice(0, start),
    ...locationBlock(cities, remote),
    '',
    ...lines.slice(end),
  ];

  return dropTitleNegatives(rebuilt, levels).join('\n');
}
