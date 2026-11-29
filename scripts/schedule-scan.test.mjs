import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'schedule-scan.sh');

test('script is valid POSIX shell syntax', () => {
  const res = spawnSync('sh', ['-n', script], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
});

test('install exits non-zero with a clear error when node is missing from PATH', () => {
  const emptyBin = mkdtempSync(join(tmpdir(), 'no-node-'));
  try {
    const res = spawnSync('/bin/sh', [script, 'install'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: emptyBin },
    });
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /node not found on PATH/);
  } finally {
    rmSync(emptyBin, { recursive: true, force: true });
  }
});
