// Run: npx tsx tests/aiApps.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { AI_APPS, orderApps } from '../src/lib/aiApps';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
  } catch (e) {
    console.error('FAIL', name);
    throw e;
  }
}

test('installed apps come first, the last used leads', () => {
  const installed = (pkg: string) => pkg === 'com.openai.chatgpt' || pkg === 'ai.perplexity.app.android';
  assert.deepEqual(
    orderApps(AI_APPS, installed, null).map((a) => a.key),
    ['chatgpt', 'perplexity', 'claude', 'gemini'],
  );
  assert.deepEqual(
    orderApps(AI_APPS, installed, 'perplexity').map((a) => a.key),
    ['perplexity', 'chatgpt', 'claude', 'gemini'],
  );
  assert.deepEqual(
    orderApps(AI_APPS, () => false, 'gemini').map((a) => a.key),
    ['gemini', 'claude', 'chatgpt', 'perplexity'],
  );
});

test('app.json lets the app see every AI app', () => {
  const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'));
  const plugin = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === './plugins/withAppQueries');
  assert.ok(plugin, 'withAppQueries plugin missing from app.json');
  assert.deepEqual([...plugin[1].packages].sort(), AI_APPS.map((a) => a.pkg).sort());
});

console.log(`aiApps: ${passed} passed`);
