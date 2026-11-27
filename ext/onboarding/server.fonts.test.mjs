// Bundled fonts: no external resources, so the page works under default-src 'none'.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSetupServer } from './server.mjs';

const FONTS_DIR = fileURLToPath(new URL('./fonts/', import.meta.url));

const start = async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'setup-'));
  const { server, token } = createSetupServer({ root });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const call = (path) => new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: 'GET', headers: { host: `127.0.0.1:${port}` } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
  t.after(() => server.close());
  return { root, token, port, call };
};

test('serves bundled woff2 fonts with the right type and signature', async (t) => {
  const s = await start(t);
  const grotesk = await s.call('/fonts/space-grotesk-latin.woff2');
  assert.equal(grotesk.status, 200);
  assert.match(grotesk.headers['content-type'], /^font\/woff2/);
  assert.ok(grotesk.body.length > 1000);
  assert.equal(grotesk.body.toString('latin1', 0, 4), 'wOF2');

  const dm = await s.call('/fonts/dm-sans-latin.woff2');
  assert.equal(dm.status, 200);
  assert.equal(dm.body.toString('latin1', 0, 4), 'wOF2');
});

test('rejects unknown, non-font and traversal names', async (t) => {
  const s = await start(t);
  assert.equal((await s.call('/fonts/missing.woff2')).status, 404);
  assert.equal((await s.call('/fonts/server.mjs')).status, 404);
  const traversal = await s.call('/fonts/..%2fserver.mjs');
  assert.ok(traversal.status === 403 || traversal.status === 404, `got ${traversal.status}`);
});

test("page allows self-hosted fonts via CSP and ships OFL licences", async (t) => {
  const s = await start(t);
  const page = await s.call('/');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-security-policy'], /font-src 'self'/);
  assert.ok(existsSync(join(FONTS_DIR, 'space-grotesk-OFL.txt')));
  assert.ok(existsSync(join(FONTS_DIR, 'dm-sans-OFL.txt')));
});
