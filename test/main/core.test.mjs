import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readV3, UnrefMessageChannel, closeOpenChannels } from '../helpers/events.mjs';
import { createMainEnv, runMainScripts } from '../helpers/main-env.mjs';
import { ISOLATED_SRC } from '../helpers/isolated-env.mjs';
import { createOptionsEnv } from '../helpers/options-env.mjs';

test.afterEach(closeOpenChannels);

test('main.js: Document.prototype descriptors and Illegal invocation on {}', () => {
  const { context } = createMainEnv();
  const DocProto = context.Document.prototype;

  const props = [
    'visibilityState', 'webkitVisibilityState', 'mozVisibilityState', 'msVisibilityState',
    'hidden', 'webkitHidden', 'mozHidden', 'msHidden',
    'prerendering', 'wasDiscarded',
    'pointerLockElement', 'webkitPointerLockElement', 'mozPointerLockElement',
    'pictureInPictureElement'
  ];

  for (const prop of props) {
    const desc = Object.getOwnPropertyDescriptor(DocProto, prop);
    assert.ok(desc, `missing descriptor for ${prop}`);
    assert.equal(desc.enumerable, true, `${prop} should be enumerable`);
    assert.equal(desc.configurable, true, `${prop} should be configurable`);
    assert.equal(typeof desc.get, 'function', `${prop} should have getter`);
    assert.throws(
      () => desc.get.call({}),
      err => err && err.name === 'TypeError' && /Illegal invocation/.test(err.message),
      `${prop} should throw on {}`
    );
  }

  assert.throws(
    () => DocProto.hasFocus.call({}),
    err => err && err.name === 'TypeError' && /Illegal invocation/.test(err.message)
  );
  assert.throws(
    () => Object.getOwnPropertyDescriptor(DocProto, 'activeElement').get.call({}),
    err => err && err.name === 'TypeError' && /Illegal invocation/.test(err.message)
  );

  assert.equal(context.document.visibilityState, 'visible');
  assert.equal(context.document.mozVisibilityState, 'visible');
  assert.equal(context.document.hidden, false);
  assert.equal(context.document.mozHidden, false);
  assert.equal(context.document.prerendering, false);
  assert.equal(context.document.wasDiscarded, false);
  assert.equal(
    Object.getOwnPropertySymbols(context).includes(Symbol.for('__lwys_ctv_reg__')),
    false,
    'transient registration symbol must not leak on globalThis'
  );
});

test('main.js: idempotent applyNow() re-injection and isolated.js re-injection', () => {
  const { context } = createMainEnv();
  const countBefore = context._listenerCount('visibilitychange');
  const getterBefore = Object.getOwnPropertyDescriptor(context.Document.prototype, 'visibilityState').get;

  runMainScripts(context);

  assert.equal(context._listenerCount('visibilitychange'), countBefore);
  assert.equal(
    Object.getOwnPropertyDescriptor(context.Document.prototype, 'visibilityState').get,
    getterBefore
  );
  assert.equal(
    Object.getOwnPropertySymbols(context).includes(Symbol.for('__lwys_ctv_reg__')),
    false,
    'transient registration symbol must not leak on globalThis'
  );

  let getCalls = 0;
  let sendMessageCalls = 0;
  const isoCtx = {
    self: null,
    window: { top: null, postMessage() {} },
    location: { hostname: 'example.com' },
    parent: { location: { hostname: 'example.com' } },
    MessageChannel: UnrefMessageChannel,
    crypto: globalThis.crypto,
    chrome: {
      storage: {
        local: {
          get(_defaults, cb) {
            getCalls++;
            cb({ enabled: true, policies: null });
          }
        },
        onChanged: { addListener() {} }
      },
      runtime: {
        sendMessage() {
          sendMessageCalls++;
          return Promise.resolve();
        }
      }
    }
  };
  isoCtx.self = isoCtx;
  isoCtx.window.top = isoCtx.window;
  vm.createContext(isoCtx);

  vm.runInContext(ISOLATED_SRC, isoCtx, { filename: 'v3/data/inject/isolated.js' });
  assert.equal(getCalls, 1);
  assert.equal(sendMessageCalls, 1);

  vm.runInContext(ISOLATED_SRC, isoCtx, { filename: 'v3/data/inject/isolated.js' });
  assert.equal(getCalls, 2);
  assert.equal(sendMessageCalls, 2);
});

test('main.js + isolated.js: MessagePort IPC handshake and prefs delivery', async () => {
  const { context, realState } = createMainEnv();
  realState.hidden = true;

  assert.equal(context.document.hidden, false);
  assert.equal(context.document.visibilityState, 'visible');

  let handshakeEvent = null;
  const origPostMessage = context.postMessage;
  context.postMessage = (data, origin, transfer) => {
    handshakeEvent = origPostMessage(data, origin, transfer);
    return handshakeEvent;
  };

  let storageListener = null;
  let currentPrefs = {
    enabled: true,
    visibility: true,
    policies: { 'example.com': ['visibility'] }
  };

  const isoCtx = {
    self: null,
    window: context.window,
    location: { hostname: 'example.com' },
    parent: { location: { hostname: 'example.com' } },
    MessageChannel: UnrefMessageChannel,
    crypto: globalThis.crypto,
    chrome: {
      storage: {
        local: { get(defaults, cb) { cb({ ...defaults, ...currentPrefs }); } },
        onChanged: { addListener(fn) { storageListener = fn; } }
      },
      runtime: { sendMessage: () => Promise.resolve() }
    }
  };
  isoCtx.self = isoCtx;
  isoCtx.window.top = isoCtx.window;
  vm.createContext(isoCtx);
  vm.runInContext(ISOLATED_SRC, isoCtx, { filename: 'v3/data/inject/isolated.js' });

  assert.ok(handshakeEvent);
  assert.equal(handshakeEvent.defaultPrevented, true);
  assert.equal(handshakeEvent._stopImmediate, true);
  assert.equal(context._listenerCount('message'), 0);

  await new Promise(r => setTimeout(r, 20));
  assert.equal(context.document.hidden, true);
  assert.equal(context.document.visibilityState, 'hidden');

  currentPrefs = { enabled: true, visibility: true, policies: {} };
  storageListener();
  await new Promise(r => setTimeout(r, 20));

  assert.equal(context.document.hidden, false);
  assert.equal(context.document.visibilityState, 'visible');
});

test('main.js: Function.prototype.toString integrity', () => {
  const { context } = createMainEnv();
  const visGetter = Object.getOwnPropertyDescriptor(context.Document.prototype, 'visibilityState').get;
  const hasFocus = context.Document.prototype.hasFocus;
  const fnToString = vm.runInContext('Function.prototype.toString', context);

  assert.doesNotMatch(fnToString.call(visGetter), /Illegal invocation/);
  assert.doesNotMatch(fnToString.call(hasFocus), /Illegal invocation/);
  assert.doesNotMatch(fnToString.call(context.PerformanceObserver), /PerfObserverProxy/);
  assert.match(fnToString.call(fnToString), /\[native code\]/);

  const userFn = vm.runInContext('(function myTestFn() { return 42; })', context);
  assert.match(fnToString.call(userFn), /return 42/);
});

test('defaults agree across main.js, isolated.js and the options page', () => {
  const handshakeSrc = readV3('data/inject/main/core/handshake.js');
  const literal = handshakeSrc.match(/DEFAULT_PREFS = (\{[\s\S]*?\});/)[1];
  const mainPrefs = vm.runInNewContext('(' + literal + ')');

  let isoDefaults = null;
  const isoCtx = {
    window: { top: null, postMessage() {} },
    location: { hostname: 'a.com' },
    parent: {},
    MessageChannel: UnrefMessageChannel,
    crypto: globalThis.crypto,
    chrome: {
      storage: { local: { get(d) { isoDefaults = d; } }, onChanged: { addListener() {} } },
      runtime: { sendMessage: () => Promise.resolve() }
    }
  };
  isoCtx.self = isoCtx;
  vm.createContext(isoCtx);
  vm.runInContext(ISOLATED_SRC, isoCtx);

  const optDefaults = createOptionsEnv({ omit: ['support', 'report'] }).state.defaults;

  for (const [key, value] of Object.entries(mainPrefs)) {
    assert.equal(isoDefaults[key], value, `isolated.js default for ${key}`);
    if (key !== 'enabled') {
      assert.equal(optDefaults[key], value, `options default for ${key}`);
    }
  }
});
