import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEvent, delay, closeOpenChannels } from '../helpers/events.mjs';
import { createMainEnv } from '../helpers/main-env.mjs';

test.afterEach(closeOpenChannels);

test('main.js: rAF ID Map across visible<->hidden transitions', async () => {
  const { context, realState, rafQueue, cancelledRealRafs } = createMainEnv();

  realState.hidden = false;
  let ran1 = false;
  const id1 = context.requestAnimationFrame(() => { ran1 = true; });
  assert.equal(rafQueue.size, 1);

  realState.hidden = true;
  context.cancelAnimationFrame(id1);
  assert.equal(cancelledRealRafs.length, 1);
  assert.equal(rafQueue.size, 0);
  assert.equal(ran1, false);

  let ran2 = false;
  const id2 = context.requestAnimationFrame(() => { ran2 = true; });
  realState.hidden = false;
  context.cancelAnimationFrame(id2);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(ran2, false);
});

test('timers.js: pending native rAF callbacks move to timers when the page hides', async () => {
  const { context, realState, rafQueue, cancelledRealRafs } = createMainEnv();
  let ran = false;
  context.requestAnimationFrame(() => { ran = true; });
  assert.equal(rafQueue.size, 1);

  realState.hidden = true;
  context.dispatchEvent(makeEvent('visibilitychange', { target: context.document }));
  assert.equal(cancelledRealRafs.length, 1);
  await delay(40);
  assert.equal(ran, true);
});

test('timers.js: rAF callbacks queued while hidden run together with one timestamp', async () => {
  const { context, realState } = createMainEnv();
  realState.hidden = true;
  const stamps = [];
  for (let i = 0; i < 3; i++) {
    context.requestAnimationFrame(ts => stamps.push(ts));
  }
  await delay(25);
  assert.equal(stamps.length, 3);
  assert.equal(new Set(stamps).size, 1);
});
