import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { corePath } from './core-path.mjs';

test('defaults to the repo-relative career-ops dir', () => {
  assert.equal(corePath('/repo', {}), join('/repo', 'career-ops'));
});

test('uses JOBFINDER_CORE when set', () => {
  assert.equal(corePath('/repo', { JOBFINDER_CORE: '/opt/career-ops' }), '/opt/career-ops');
});
