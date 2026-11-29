import { join, resolve } from 'node:path';

// JOBFINDER_CORE overrides where the career-ops checkout lives; otherwise it sits next to this repo.
export function corePath(root, env = process.env) {
  return env.JOBFINDER_CORE ? resolve(env.JOBFINDER_CORE) : join(root, 'career-ops');
}
