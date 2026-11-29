#!/usr/bin/env node
// Turns on the shipped company lists in a career-ops checkout.
//   node scripts/companies.mjs install [--pages] [--dry-run]
// install: links the extra providers and adds the saved boards to career-ops/portals.yml.
// --pages: also adds career pages without a known system (rendered in a browser on every scan, slower).
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, symlinkSync, appendFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { boardFromAts, mergeBoards } from '../ext/companies/portals.mjs';
import { corePath } from './core-path.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORE = corePath(ROOT);
const PROVIDERS = readdirSync(join(ROOT, 'ext', 'providers'))
  .filter((file) => file.endsWith('.mjs') && !file.endsWith('.test.mjs'))
  .map((file) => file.slice(0, -'.mjs'.length))
  .sort();

export function boardsFrom(saved, companies, { pages = false, known = new Set() } = {}) {
  const boards = [...saved];
  for (const company of companies) {
    let recognised = false;
    for (const { vendor, url } of company.ats) {
      const board = boardFromAts(vendor, url);
      if (board && known.has(vendor)) {
        boards.push({ name: company.name, careers_url: board, provider: vendor });
        recognised = true;
      }
    }
    const page = company.careersUrls?.[0];
    if (pages && !recognised && page?.startsWith('https://') && !/[\s"]/.test(page)) {
      boards.push({ name: company.name, careers_url: page, provider: 'careers-page' });
    }
  }
  return boards;
}

function linkProviders() {
  const exclude = join(CORE, '.git', 'info', 'exclude');
  for (const id of PROVIDERS) {
    const link = join(CORE, 'providers', `${id}.mjs`);
    if (lstatSync(link, { throwIfNoEntry: false })) continue;
    symlinkSync(relative(dirname(link), join(ROOT, 'ext', 'providers', `${id}.mjs`)), link);
    if (existsSync(exclude)) appendFileSync(exclude, `\n/providers/${id}.mjs\n`);
  }
}

async function main([command, ...flags]) {
  if (command !== 'install') throw new Error('usage: node scripts/companies.mjs install [--pages] [--dry-run]');
  const portals = join(CORE, 'portals.yml');
  if (!existsSync(portals)) throw new Error('career-ops/portals.yml not found: finish career-ops onboarding first');
  const dryRun = flags.includes('--dry-run');
  if (!dryRun) linkProviders();
  const load = (file) => JSON.parse(readFileSync(join(ROOT, 'ext', 'data', file), 'utf8'));
  const { loadProviders } = await import(pathToFileURL(join(CORE, 'providers', '_registry.mjs')).href);
  const known = new Set([...(await loadProviders(join(CORE, 'providers'))).keys(), ...PROVIDERS]);
  const boards = boardsFrom(load('boards-pl.json'), load('companies-wroclaw.json'), { pages: flags.includes('--pages'), known });
  const { text, added } = mergeBoards(readFileSync(portals, 'utf8'), boards);
  const yaml = await import(pathToFileURL(join(CORE, 'node_modules', 'js-yaml', 'dist', 'js-yaml.mjs')).href);
  yaml.load(text); // never write a file the scanner cannot read
  if (!dryRun && added) {
    mkdirSync(join(CORE, 'data'), { recursive: true });
    copyFileSync(portals, join(CORE, 'data', 'portals.before-install.yml'));
    writeFileSync(portals, text);
  }
  console.log(`${dryRun ? 'Do dodania' : 'Dodano'}: ${added} firm`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
