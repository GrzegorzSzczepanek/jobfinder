#!/usr/bin/env node
// Runs career-ops openai-eval.mjs against DeepSeek or Kimi, with keys saved in the web UI or ./.env.
// Usage: node scripts/llm-eval.mjs <deepseek|kimi> --file jd.txt [openai-eval options]
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { corePath } from './core-path.mjs';

export const PROVIDERS = {
  deepseek: { url: 'https://api.deepseek.com', model: 'deepseek-flash', env: 'DEEPSEEK' },
  kimi: { url: 'https://api.moonshot.ai/v1', model: 'kimi-k3.1-pro', env: 'MOONSHOT' },
};

export function childEnv(name, env) {
  const p = PROVIDERS[name];
  if (!p) throw new Error(`unknown provider "${name}", expected: ${Object.keys(PROVIDERS).join(', ')}`);
  const key = env[`${p.env}_API_KEY`];
  if (!key) throw new Error(`missing ${p.env}_API_KEY (save it in the web UI under Config, or in .env)`);
  return {
    ...env,
    OPENAI_API_KEY: key,
    OPENAI_BASE_URL: env[`${p.env}_BASE_URL`] || p.url,
    OPENAI_MODEL: env[`${p.env}_MODEL`] || p.model,
  };
}

function main([name, ...rest]) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const careerOps = corePath(root);
  // The first file wins: keys saved in the web UI, then a hand-written ./.env.
  for (const envFile of [join(careerOps, '.env'), join(root, '.env')]) {
    if (existsSync(envFile)) process.loadEnvFile(envFile);
  }
  // The child runs inside career-ops, so a relative --file has to be resolved here.
  const args = rest.map((a, i) => (rest[i - 1] === '--file' ? resolve(a) : a));
  const res = spawnSync(process.execPath, [join(careerOps, 'openai-eval.mjs'), ...args], {
    cwd: careerOps,
    env: childEnv(name, process.env),
    stdio: 'inherit',
  });
  return res.status ?? 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
