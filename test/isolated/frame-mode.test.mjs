import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { delay, closeOpenChannels } from '../helpers/events.mjs';
import { createMainEnv } from '../helpers/main-env.mjs';
import { frameEnv, runFrameIsolated } from '../helpers/isolated-env.mjs';

test.afterEach(closeOpenChannels);

test('guard.js: frame mode leaves the top document untouched', () => {
  const { context, realState } = frameEnv({ isTop: true });
  realState.hidden = true;
  assert.equal(context.document.visibilityState, 'hidden');
  assert.equal(context.document.hidden, true);
  assert.equal(
    vm.runInContext('Symbol.for("__lwys_ctv_frame__") in globalThis', context),
    false,
    'the frame flag must not stay on globalThis'
  );
});

test('main.js: a frame-mode iframe is patched but inactive until prefs arrive', () => {
  const { context, realState } = frameEnv({ isTop: false });
  realState.hidden = true;
  assert.equal(context.document.visibilityState, 'hidden');
  assert.equal(context.document.hidden, true);
  const getter = Object.getOwnPropertyDescriptor(context.Document.prototype, 'visibilityState').get;
  assert.equal(getter[Symbol.for('__lwys_ctv_installed__')], true, 'patches are installed');
});

test('isolated.js: frame mode does nothing in the top document', () => {
  const { sent, posted, isoCtx } = runFrameIsolated({ isTop: true, ancestors: [], prefs: { hosts: ['*'] } });
  assert.equal(posted(), 0);
  assert.deepEqual(sent, []);
  assert.equal(isoCtx.PROTECTED, undefined);
  assert.equal(isoCtx.FRAME_MODE, undefined);
});

test('isolated.js: a third-party iframe of a listed site is protected', async () => {
  const { context, realState } = frameEnv({ isTop: false });
  realState.hidden = true;
  const { sent } = runFrameIsolated({
    context,
    isTop: false,
    ancestors: ['https://inner.example', 'https://www.abc.com'],
    prefs: { hosts: ['*.abc.com'] }
  });
  await delay();
  assert.equal(context.document.visibilityState, 'visible');
  assert.equal(context.document.hidden, false);
  assert.deepEqual(sent, [], 'only the top document paints the badge');
});

test('isolated.js: a frame-mode iframe stays inactive when its top site is not listed', async () => {
  const { context, realState } = frameEnv({ isTop: false });
  realState.hidden = true;
  runFrameIsolated({
    context,
    isTop: false,
    ancestors: ['https://other.com'],
    prefs: { hosts: ['abc.com'] }
  });
  await delay();
  assert.equal(context.document.visibilityState, 'hidden');
});

test('isolated.js: the iframes option and an "iframes" policy turn frame mode off', async () => {
  for (const prefs of [
    { hosts: ['abc.com'], iframes: false },
    { hosts: ['abc.com'], policies: { 'abc.com': ['iframes'] } },
    { hosts: ['abc.com'], enabled: false }
  ]) {
    const { context, realState } = frameEnv({ isTop: false });
    realState.hidden = true;
    runFrameIsolated({ context, isTop: false, ancestors: ['https://abc.com'], prefs });
    await delay();
    assert.equal(context.document.visibilityState, 'hidden', JSON.stringify(prefs));
  }
});

test('isolated.js: supports wildcard and case-insensitive policies', async () => {
  const { context, realState } = frameEnv({ isTop: false });
  realState.hidden = true;
  runFrameIsolated({
    context,
    isTop: false,
    ancestors: ['https://app.ABC.com'],
    prefs: {
      hosts: ['*.abc.com'],
      policies: { '*.abc.com': ['visibility'] }
    }
  });
  await delay();
  assert.equal(context.document.visibilityState, 'hidden');
});

test('frameMode on unlisted site does not track setInterval or skip unload before active', () => {
  const calls = [];
  let vmWin;
  let workerConstructed = false;
  const { context } = createMainEnv({
    onProtoAddEventListener(type) {
      calls.push(type);
    },
    setupContext(ctx) {
      ctx.top = {};
      ctx.Worker = function() { workerConstructed = true; };
      ctx.Blob = function() {};
      ctx.URL = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
      ctx.setInterval = () => 42;
      ctx.clearInterval = () => {};
      vm.runInContext('globalThis[Symbol.for("__lwys_ctv_frame__")] = true', ctx);
    }
  });
  vmWin = vm.runInContext('window', context);
  context.document.permissionsPolicy = {
    allowsFeature: () => false
  };

  const iv = context.setInterval(() => {}, 10);
  assert.equal(iv, 42);
  assert.equal(workerConstructed, false);

  context.EventTarget.prototype.addEventListener.call(vmWin, 'unload', () => {});
  assert.deepEqual(calls, ['unload']);
});
