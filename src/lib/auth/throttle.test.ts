// Run: npx tsx src/lib/auth/throttle.test.ts
import assert from 'node:assert/strict';
import { MAX_FAILS, PAUSE_SEC, takeFromMemory } from './throttle';
import { SESSION_MAX_AGE_SEC, createSessionValue, verifySessionValue } from './session';

async function main() {
  const t0 = 1_000_000;
  for (let i = 1; i <= MAX_FAILS; i++) assert.equal(takeFromMemory('a', t0).allowed, true, `try ${i}`);
  assert.equal(takeFromMemory('a', t0 + 1000).allowed, false, '6th try is paused');
  assert.equal(takeFromMemory('b', t0).allowed, true, 'another address is not paused');
  assert.equal(takeFromMemory('a', t0 + PAUSE_SEC * 1000).allowed, true, 'the pause ends after 15 minutes');

  const now = Date.now();
  const value = await createSessionValue('s', now);
  assert.equal(await verifySessionValue(value, 's', now), true);
  assert.equal(await verifySessionValue(value, 's', now + SESSION_MAX_AGE_SEC * 1000 + 1), false, 'ends after 7 days');
  const old = await createSessionValue('s', now + 23 * 24 * 60 * 60 * 1000);
  assert.equal(await verifySessionValue(old, 's', now), false, 'a 30-day cookie no longer passes');
  console.log('ok');
}
main();
