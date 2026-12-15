import test from 'node:test';
import assert from 'node:assert/strict';
import { delay, closeOpenChannels } from '../helpers/events.mjs';
import { createMainEnv, setPrefs, installMockWorker } from '../helpers/main-env.mjs';

test.afterEach(closeOpenChannels);

test('worker-timers.js: with the option on, timers run through the Worker', async () => {
  let stats;
  const { context } = createMainEnv({ setupContext(ctx) { stats = installMockWorker(ctx); } });
  await setPrefs(context, { timers: true });

  let fired = 0;
  context.setTimeout(() => fired++, 5);
  const cancelled = context.setTimeout(() => fired += 100, 5);
  context.clearTimeout(cancelled);
  let ticks = 0;
  const iv = context.setInterval(() => ticks++, 5);
  await delay(40);
  context.clearInterval(iv);
  const ticksAtClear = ticks;
  await delay(20);

  assert.equal(stats.created, 1);
  assert.ok(stats.sets.length >= 3);
  assert.equal(fired, 1);
  assert.ok(ticksAtClear >= 2, 'interval repeats');
  assert.equal(ticks, ticksAtClear, 'clearInterval stops it');
});

test('worker-timers.js: with the option off, no Worker is created', async () => {
  let stats;
  const { context } = createMainEnv({ setupContext(ctx) { stats = installMockWorker(ctx); } });
  await setPrefs(context, { timers: false });
  let fired = false;
  context.setTimeout(() => { fired = true; }, 1);
  await delay(10);
  assert.equal(fired, true);
  assert.equal(stats.created, 0);
});

test('worker-timers.js: intervals created before prefs arrive move to the Worker', async () => {
  let stats;
  const { context } = createMainEnv({ setupContext(ctx) { stats = installMockWorker(ctx); } });
  let ticks = 0;
  const iv = context.setInterval(() => ticks++, 5);
  await setPrefs(context, { timers: true });
  assert.ok(stats.sets.includes(iv), 'the same id is now scheduled in the Worker');
  await delay(30);
  context.clearInterval(iv);
  assert.ok(ticks >= 2);
  assert.ok(stats.clears.includes(iv));
});

test('worker-timers.js: falls back to native timers when the Worker cannot be created', async () => {
  const { context } = createMainEnv({ setupContext(ctx) { installMockWorker(ctx, { throwOnCreate: true }); } });
  await setPrefs(context, { timers: true });
  let fired = false;
  context.setTimeout(() => { fired = true; }, 2);
  await delay(15);
  assert.equal(fired, true);
});

test('worker-timers.js: pending timers are rescheduled natively when the Worker errors', async () => {
  const { context } = createMainEnv({ setupContext(ctx) { installMockWorker(ctx, { errorAsync: true }); } });
  await setPrefs(context, { timers: true });
  let fired = false;
  context.setTimeout(() => { fired = true; }, 2);
  await delay(20);
  assert.equal(fired, true);
});

test('worker-timers.js: interval ticks queued while the page was busy run once', async () => {
  let stats;
  const { context } = createMainEnv({ setupContext(ctx) { stats = installMockWorker(ctx); } });
  await setPrefs(context, { timers: true });
  let ticks = 0;
  const iv = context.setInterval(() => ticks++, 1000);
  for (let i = 0; i < 3; i++) {
    stats.instance.onmessage({ data: iv });
  }
  context.clearInterval(iv);
  assert.equal(ticks, 1);
});
