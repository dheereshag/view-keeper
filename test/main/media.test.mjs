import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEvent, delay, closeOpenChannels } from '../helpers/events.mjs';
import { createMainEnv, createCapturingEnv } from '../helpers/main-env.mjs';

test.afterEach(closeOpenChannels);

test('main.js: WakeLock spoofing and auto-re-request on visible', async () => {
  const { context, realState, wakeLockRequests, wakeLockSentinels } = createMainEnv();

  const sentinel = await context.navigator.wakeLock.request('screen');
  assert.equal(wakeLockRequests.length, 1);

  realState.hidden = true;
  const relEv = makeEvent('release');
  wakeLockSentinels[0].released = true;
  wakeLockSentinels[0].dispatchEvent(relEv);

  assert.equal(relEv.defaultPrevented, true);
  assert.equal(sentinel.released, false);

  let pageVisListenerCalled = false;
  context.addEventListener('visibilitychange', () => {
    pageVisListenerCalled = true;
  }, true);
  realState.hidden = false;
  const visEv = makeEvent('visibilitychange', { target: context.document });
  context.dispatchEvent(visEv);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(wakeLockRequests.length, 2);
  assert.equal(pageVisListenerCalled, false);
  assert.equal(visEv.defaultPrevented, true);
});

test('media.js: WakeLock proxy follows re-acquired sentinels across cycles', async () => {
  const { context, realState, wakeLockRequests, wakeLockSentinels } = createMainEnv();
  const lock = await context.navigator.wakeLock.request('screen');

  const fn = () => {};
  lock.onrelease = fn;
  assert.equal(wakeLockSentinels[0].onrelease, fn);

  const cycle = async index => {
    realState.hidden = true;
    const rel = makeEvent('release');
    wakeLockSentinels[index].released = true;
    wakeLockSentinels[index].dispatchEvent(rel);
    assert.equal(rel.defaultPrevented, true, `release #${index} blocked while hidden`);
    realState.hidden = false;
    context.dispatchEvent(makeEvent('visibilitychange', { target: context.document }));
    await delay(10);
  };

  await cycle(0);
  assert.equal(wakeLockRequests.length, 2);
  assert.equal(lock.released, false, 'reads the re-acquired sentinel');
  assert.equal(wakeLockSentinels[1].onrelease, fn, 'onrelease carried over');

  await cycle(1);
  assert.equal(wakeLockRequests.length, 3, 'second cycle is protected too');
});

test('media.js: page-initiated WakeLock release is not re-requested', async () => {
  const { context, realState, wakeLockRequests } = createMainEnv();
  const lock = await context.navigator.wakeLock.request('screen');
  await lock.release();
  assert.equal(lock.released, true);

  realState.hidden = false;
  context.dispatchEvent(makeEvent('visibilitychange', { target: context.document }));
  await delay(10);
  assert.equal(wakeLockRequests.length, 1);
});

test('media.js: WakeLock release is a stable function', async () => {
  const { context } = createMainEnv();
  const lock = await context.navigator.wakeLock.request('screen');
  assert.equal(lock.release, lock.release);
});

test('media.js: page-initiated release while hidden is not hidden from the page', async () => {
  const { context, realState } = createMainEnv();
  const lock = await context.navigator.wakeLock.request('screen');
  let pageSaw = false;
  lock.addEventListener('release', () => { pageSaw = true; });
  realState.hidden = true;
  await lock.release();
  assert.equal(pageSaw, true);
  assert.equal(lock.released, true);
});

test('media.js: AudioContext statechange listeners are suppressed while hidden', () => {
  const { context, realState, add } = createCapturingEnv();
  const ac = Object.create(context.BaseAudioContext.prototype);
  let calls = 0;
  const fn = add(ac, 'statechange', () => calls++);
  assert.notEqual(fn, undefined);
  fn.call(ac, makeEvent('statechange'));
  assert.equal(calls, 1, 'visible: delivered');
  realState.hidden = true;
  fn.call(ac, makeEvent('statechange'));
  assert.equal(calls, 1, 'hidden: suppressed');
});

test('media.js: onstatechange handler is suppressed while hidden', () => {
  const { context, realState } = createMainEnv({
    setupContext(ctx) {
      Object.defineProperty(ctx.BaseAudioContext.prototype, 'onstatechange', {
        configurable: true,
        enumerable: true,
        get() { return this._h || null; },
        set(v) { this._h = v; }
      });
    }
  });
  const ac = Object.create(context.BaseAudioContext.prototype);
  let calls = 0;
  const handler = () => calls++;
  ac.onstatechange = handler;
  assert.equal(ac.onstatechange, handler, 'getter returns the page handler');
  realState.hidden = true;
  ac._h(makeEvent('statechange'));
  assert.equal(calls, 0);
  realState.hidden = false;
  ac._h(makeEvent('statechange'));
  assert.equal(calls, 1);
});

test('media.js: XRSession visibilitychange is suppressed while hidden', () => {
  const { context, realState, add } = createCapturingEnv();
  const xr = Object.create(context.XRSession.prototype);
  let calls = 0;
  const fn = add(xr, 'visibilitychange', () => calls++);
  realState.hidden = true;
  fn.call(xr, makeEvent('visibilitychange'));
  assert.equal(calls, 0);
});
