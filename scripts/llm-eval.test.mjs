import { test } from 'node:test';
import assert from 'node:assert/strict';
import { childEnv } from './llm-eval.mjs';

test('maps provider key to the OpenAI-compatible variables', () => {
  const env = childEnv('deepseek', { DEEPSEEK_API_KEY: 'k1', OPENAI_API_KEY: 'other' });
  assert.equal(env.OPENAI_API_KEY, 'k1');
  assert.equal(env.OPENAI_BASE_URL, 'https://api.deepseek.com');
  assert.equal(env.OPENAI_MODEL, 'deepseek-flash');
});

test('model and base URL can be overridden', () => {
  const env = childEnv('kimi', { MOONSHOT_API_KEY: 'k2', MOONSHOT_MODEL: 'm', MOONSHOT_BASE_URL: 'http://x/v1' });
  assert.equal(env.OPENAI_MODEL, 'm');
  assert.equal(env.OPENAI_BASE_URL, 'http://x/v1');
});

test('fails clearly without a key or with an unknown provider', () => {
  assert.throws(() => childEnv('kimi', {}), /MOONSHOT_API_KEY/);
  assert.throws(() => childEnv('nope', {}), /unknown provider/);
});
