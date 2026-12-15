import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const openChannels = [];
class UnrefMessageChannel extends MessageChannel {
  constructor() {
    super();
    openChannels.push(this);
  }
}

test.afterEach(() => {
  while (openChannels.length) {
    const ch = openChannels.pop();
    ch.port1.close();
    ch.port2.close();
  }
});

const readV3 = rel => fs.readFileSync(path.join(ROOT, 'v3', rel), 'utf8');

const MAIN_SCRIPTS = [
  'data/inject/main/guard.js',
  'data/inject/main/visibility.js',
  'data/inject/main/focus.js',
  'data/inject/main/mouse.js',
  'data/inject/main/lifecycle.js',
  'data/inject/main/idle.js',
  'data/inject/main/fullscreen.js',
  'data/inject/main/media.js',
  'data/inject/main/worker-timers.js',
  'data/inject/main/timers.js',
  'data/inject/main/events.js',
  'data/inject/main.js'
];
const MAIN_SRCS = MAIN_SCRIPTS.map(rel => ({ rel, src: readV3(rel) }));
const runMainScripts = context => {
  for (const { rel, src } of MAIN_SRCS) {
    vm.runInContext(src, context, { filename: 'v3/' + rel });
  }
};
const ISOLATED_SRC = readV3('data/inject/isolated.js');
const OPTIONS_SRC = readV3('data/options/index.js');
const WORKER_SRC = readV3('worker.js');

function makeEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      if (!listeners.has(type)) {
        listeners.set(type, []);
      }
      listeners.get(type).push({ fn, capture });
    },
    removeEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      const list = listeners.get(type);
      if (!list) {
        return;
      }
      const idx = list.findIndex(item => item.fn === fn && item.capture === capture);
      if (idx !== -1) {
        list.splice(idx, 1);
      }
    },
    dispatchEvent(event) {
      const list = (listeners.get(event.type) || []).slice();
      for (const { fn } of list) {
        if (event._stopImmediate) {
          break;
        }
        fn.call(this, event);
      }
      return !event.defaultPrevented;
    },
    _listenerCount(type) {
      return (listeners.get(type) || []).length;
    }
  };
}

function makeEvent(type, extra = {}) {
  const ev = {
    type,
    cancelable: true,
    defaultPrevented: false,
    _stopPropagation: false,
    _stopImmediate: false,
    preventDefault() {
      if (this.cancelable) {
        this.defaultPrevented = true;
      }
    },
    stopPropagation() {
      this._stopPropagation = true;
    },
    stopImmediatePropagation() {
      this._stopImmediate = true;
    },
    ...extra
  };
  return ev;
}

function createMainEnv(options = {}) {
  const realState = {
    hidden: false,
    hasFocus: true,
    activeElement: null,
    pointerLockElement: null,
    fullscreenElement: null,
    pipElement: null,
    activationStart: 123.45,
    userActive: false,
    userHasBeenActive: false,
    inputPending: true,
    audioState: 'suspended',
    playbackState: 'paused',
    xrVisState: 'hidden-blurred',
    idleUserState: 'idle',
    idleScreenState: 'locked',
    perfEntries: [
      { entryType: 'visibility-state', name: 'hidden', startTime: 10 },
      { entryType: 'visibility-state', name: 'visible', startTime: 0 },
      { entryType: 'mark', name: 'custom', startTime: 5 }
    ]
  };

  const winTarget = makeEventTarget();
  const docTarget = makeEventTarget();
  const visualViewport = makeEventTarget();
  const screenObj = makeEventTarget();
  const docPip = makeEventTarget();
  const navObj = makeEventTarget();

  const rafQueue = new Map();
  const cancelledRealRafs = [];
  let realRafSeq = 1000;

  const idleQueue = new Map();
  const cancelledRealIdles = [];
  let realIdleSeq = 2000;

  const vfcQueue = new Map();
  const cancelledRealVfcs = [];
  let realVfcSeq = 3000;

  const wakeLockRequests = [];
  const wakeLockSentinels = [];

  class EventTarget {}
  EventTarget.prototype.addEventListener = options.onProtoAddEventListener || function() {};
  EventTarget.prototype.removeEventListener = function() {};

  class Window {}
  class Document {}
  Object.defineProperties(Document.prototype, {
    visibilityState: { enumerable: true, configurable: true, get() { return realState.hidden ? 'hidden' : 'visible'; } },
    webkitVisibilityState: { enumerable: true, configurable: true, get() { return realState.hidden ? 'hidden' : 'visible'; } },
    mozVisibilityState: { enumerable: true, configurable: true, get() { return realState.hidden ? 'hidden' : 'visible'; } },
    msVisibilityState: { enumerable: true, configurable: true, get() { return realState.hidden ? 'hidden' : 'visible'; } },
    hidden: { enumerable: true, configurable: true, get() { return realState.hidden; } },
    webkitHidden: { enumerable: true, configurable: true, get() { return realState.hidden; } },
    mozHidden: { enumerable: true, configurable: true, get() { return realState.hidden; } },
    msHidden: { enumerable: true, configurable: true, get() { return realState.hidden; } },
    prerendering: { enumerable: true, configurable: true, get() { return true; } },
    wasDiscarded: { enumerable: true, configurable: true, get() { return true; } },
    activeElement: { enumerable: true, configurable: true, get() { return realState.activeElement; } },
    pointerLockElement: { enumerable: true, configurable: true, get() { return realState.pointerLockElement; } },
    webkitPointerLockElement: { enumerable: true, configurable: true, get() { return realState.pointerLockElement; } },
    mozPointerLockElement: { enumerable: true, configurable: true, get() { return realState.pointerLockElement; } },
    fullscreenElement: { enumerable: true, configurable: true, get() { return realState.fullscreenElement; } },
    webkitFullscreenElement: { enumerable: true, configurable: true, get() { return realState.fullscreenElement; } },
    mozFullScreenElement: { enumerable: true, configurable: true, get() { return realState.fullscreenElement; } },
    msFullscreenElement: { enumerable: true, configurable: true, get() { return realState.fullscreenElement; } },
    fullscreen: { enumerable: true, configurable: true, get() { return Boolean(realState.fullscreenElement); } },
    webkitIsFullScreen: { enumerable: true, configurable: true, get() { return Boolean(realState.fullscreenElement); } },
    mozFullScreen: { enumerable: true, configurable: true, get() { return Boolean(realState.fullscreenElement); } },
    pictureInPictureElement: { enumerable: true, configurable: true, get() { return realState.pipElement; } }
  });
  Document.prototype.hasFocus = function() {
    return realState.hasFocus;
  };

  class Performance {}
  Performance.prototype.now = () => Date.now();
  Performance.prototype.getEntries = () => realState.perfEntries;
  Performance.prototype.getEntriesByType = type => realState.perfEntries.filter(e => e.entryType === type);
  Performance.prototype.getEntriesByName = (name, type) =>
    realState.perfEntries.filter(e => e.name === name && (!type || e.entryType === type));

  const perfObserverInstances = [];
  class PerformanceObserver {
    constructor(cb) {
      this._cb = cb;
      perfObserverInstances.push(this);
    }
    observe() {}
    disconnect() {}
    trigger(entries) {
      const list = {
        getEntries: () => entries,
        getEntriesByType: type => entries.filter(e => e.entryType === type),
        getEntriesByName: (name, type) => entries.filter(e => e.name === name && (!type || e.entryType === type))
      };
      this._cb(list, this);
    }
  }

  class PerformanceNavigationTiming {}
  Object.defineProperty(PerformanceNavigationTiming.prototype, 'activationStart', {
    configurable: true,
    enumerable: true,
    get() { return realState.activationStart; }
  });

  const idleInstances = [];
  class IdleDetector {
    constructor() {
      const et = makeEventTarget();
      this.addEventListener = et.addEventListener.bind(et);
      this.removeEventListener = et.removeEventListener.bind(et);
      this.dispatchEvent = et.dispatchEvent.bind(et);
      idleInstances.push(this);
    }
    static requestPermission() {
      return Promise.resolve('denied');
    }
  }
  Object.defineProperties(IdleDetector.prototype, {
    userState: { configurable: true, enumerable: true, get() { return realState.idleUserState; } },
    screenState: { configurable: true, enumerable: true, get() { return realState.idleScreenState; } }
  });

  class UserActivation {}
  Object.defineProperties(UserActivation.prototype, {
    isActive: { configurable: true, enumerable: true, get() { return realState.userActive; } },
    hasBeenActive: { configurable: true, enumerable: true, get() { return realState.userHasBeenActive; } }
  });

  class Scheduling {}
  Scheduling.prototype.isInputPending = () => realState.inputPending;

  class Keyboard {}
  Keyboard.prototype.lock = () => Promise.resolve('locked-real');
  Keyboard.prototype.unlock = () => 'unlocked-real';

  class BaseAudioContext {}
  Object.defineProperty(BaseAudioContext.prototype, 'state', {
    configurable: true,
    enumerable: true,
    get() { return realState.audioState; }
  });

  class MediaSession {}
  Object.defineProperty(MediaSession.prototype, 'playbackState', {
    configurable: true,
    enumerable: true,
    get() { return realState.playbackState; }
  });

  class XRSession {}
  Object.defineProperty(XRSession.prototype, 'visibilityState', {
    configurable: true,
    enumerable: true,
    get() { return realState.xrVisState; }
  });

  class HTMLVideoElement {}
  HTMLVideoElement.prototype.requestVideoFrameCallback = cb => {
    const id = realVfcSeq++;
    vfcQueue.set(id, cb);
    return id;
  };
  HTMLVideoElement.prototype.cancelVideoFrameCallback = id => {
    cancelledRealVfcs.push(id);
    vfcQueue.delete(id);
  };

  class HTMLIFrameElement {}

  const document = Object.create(Document.prototype);
  document.documentElement = { tagName: 'HTML' };
  document.body = { tagName: 'BODY' };
  document.addEventListener = docTarget.addEventListener.bind(docTarget);
  document.removeEventListener = docTarget.removeEventListener.bind(docTarget);
  document.dispatchEvent = docTarget.dispatchEvent.bind(docTarget);
  document.querySelectorAll = () => [];

  const context = {
    Window,
    Document,
    EventTarget,
    Performance,
    PerformanceObserver,
    PerformanceNavigationTiming,
    IdleDetector,
    UserActivation,
    Scheduling,
    Keyboard,
    BaseAudioContext,
    MediaSession,
    XRSession,
    HTMLVideoElement,
    HTMLIFrameElement,
    document,
    visualViewport,
    screen: screenObj,
    documentPictureInPicture: docPip,
    navigation: navObj,
    performance: Object.create(Performance.prototype),
    navigator: {
      scheduling: Object.create(Scheduling.prototype),
      wakeLock: {
        request(type = 'screen') {
          wakeLockRequests.push(type);
          const et = makeEventTarget();
          let onrelease = null;
          const sentinel = {
            type,
            released: false,
            addEventListener: et.addEventListener.bind(et),
            removeEventListener: et.removeEventListener.bind(et),
            dispatchEvent: et.dispatchEvent.bind(et),
            release() {
              if (this !== sentinel) {
                throw new TypeError('Illegal invocation');
              }
              sentinel.released = true;
              et.dispatchEvent(makeEvent('release'));
              return Promise.resolve();
            }
          };
          /* native accessor: throws when invoked on anything but the real sentinel */
          Object.defineProperty(sentinel, 'onrelease', {
            configurable: true,
            enumerable: true,
            get() {
              if (this !== sentinel) {
                throw new TypeError('Illegal invocation');
              }
              return onrelease;
            },
            set(v) {
              if (this !== sentinel) {
                throw new TypeError('Illegal invocation');
              }
              onrelease = v;
            }
          });
          wakeLockSentinels.push(sentinel);
          return Promise.resolve(sentinel);
        }
      }
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    MessageChannel: UnrefMessageChannel,
    matchMedia: query => ({ media: query, matches: false }),
    requestAnimationFrame: cb => {
      const id = realRafSeq++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame: id => {
      cancelledRealRafs.push(id);
      rafQueue.delete(id);
    },
    requestIdleCallback: cb => {
      const id = realIdleSeq++;
      idleQueue.set(id, cb);
      return id;
    },
    cancelIdleCallback: id => {
      cancelledRealIdles.push(id);
      idleQueue.delete(id);
    },
    addEventListener: winTarget.addEventListener.bind(winTarget),
    removeEventListener: winTarget.removeEventListener.bind(winTarget),
    dispatchEvent: winTarget.dispatchEvent.bind(winTarget),
    _listenerCount: winTarget._listenerCount.bind(winTarget),
    postMessage(data, _origin, transfer = []) {
      const vmWin = vm.runInContext('window', context);
      const ev = makeEvent('message', {
        source: vmWin,
        data,
        ports: transfer
      });
      winTarget.dispatchEvent(ev);
      return ev;
    }
  };
  context.window = context;
  context.self = context;
  context.top = context;

  vm.createContext(context);
  if (options.setupContext) {
    options.setupContext(context);
  }
  runMainScripts(context);

  return {
    context,
    realState,
    winTarget,
    navObj,
    perfObserverInstances,
    idleInstances,
    rafQueue,
    cancelledRealRafs,
    wakeLockRequests,
    wakeLockSentinels
  };
}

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

  // Re-run main scripts (simulating applyNow)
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

  // Test isolated.js idempotency
  let getCalls = 0;
  let sendMessageCalls = 0;
  const isoCtx = {
    self: null,
    window: {
      top: null,
      postMessage() {}
    },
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

  // Before isolated.js runs, synchronous default-enabled state is active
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
        local: {
          get(defaults, cb) {
            cb({ ...defaults, ...currentPrefs });
          }
        },
        onChanged: {
          addListener(fn) {
            storageListener = fn;
          }
        }
      },
      runtime: {
        sendMessage() {
          return Promise.resolve();
        }
      }
    }
  };
  isoCtx.self = isoCtx;
  isoCtx.window.top = isoCtx.window;
  vm.createContext(isoCtx);
  vm.runInContext(ISOLATED_SRC, isoCtx, { filename: 'v3/data/inject/isolated.js' });

  // Handshake event should have been intercepted and stopped in capture phase
  assert.ok(handshakeEvent);
  assert.equal(handshakeEvent.defaultPrevented, true);
  assert.equal(handshakeEvent._stopImmediate, true);
  assert.equal(context._listenerCount('message'), 0);

  // Wait for MessagePort delivery
  await new Promise(r => setTimeout(r, 20));

  // Policy disabled 'visibility' for example.com -> delegates to realState
  assert.equal(context.document.hidden, true);
  assert.equal(context.document.visibilityState, 'hidden');

  // Update prefs via storage.onChanged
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

  // Wrapper functions return their original function's toString (not the wrapper's source)
  assert.doesNotMatch(fnToString.call(visGetter), /Illegal invocation/);
  assert.doesNotMatch(fnToString.call(hasFocus), /Illegal invocation/);
  assert.doesNotMatch(fnToString.call(context.PerformanceObserver), /PerfObserverProxy/);
  assert.match(fnToString.call(fnToString), /\[native code\]/);

  const userFn = vm.runInContext('(function myTestFn() { return 42; })', context);
  assert.match(fnToString.call(userFn), /return 42/);
});

test('main.js: focusin/focusout (!realHasFocus check), pointerleave/pointerout, moz*, freeze/resume, prerendering', () => {
  const { context, realState } = createMainEnv();

  // focusin/focusout with relatedTarget === null and !realHasFocus() -> blocked
  realState.hasFocus = false;
  const innerEl = { tagName: 'INPUT' };
  const fiBlocked = makeEvent('focusin', { target: innerEl, relatedTarget: null });
  context.dispatchEvent(fiBlocked);
  assert.equal(fiBlocked.defaultPrevented, true);
  assert.equal(fiBlocked._stopImmediate, true);

  const foBlocked = makeEvent('focusout', { target: innerEl, relatedTarget: null });
  context.dispatchEvent(foBlocked);
  assert.equal(foBlocked.defaultPrevented, true);

  // When realHasFocus() is true and target is an input -> NOT blocked
  realState.hasFocus = true;
  const fiAllowed = makeEvent('focusin', { target: innerEl, relatedTarget: null });
  context.dispatchEvent(fiAllowed);
  assert.equal(fiAllowed.defaultPrevented, false);

  // pointerleave / pointerout
  const plDoc = makeEvent('pointerleave', { target: context.document.documentElement, relatedTarget: innerEl });
  context.dispatchEvent(plDoc);
  assert.equal(plDoc.defaultPrevented, true);

  const plInner = makeEvent('pointerleave', { target: innerEl, relatedTarget: context.document.body });
  context.dispatchEvent(plInner);
  assert.equal(plInner.defaultPrevented, false);

  // mouseenter / pointerenter
  const meDoc = makeEvent('mouseenter', { target: context.document.documentElement, relatedTarget: innerEl });
  context.dispatchEvent(meDoc);
  assert.equal(meDoc.defaultPrevented, true);

  const peNull = makeEvent('pointerenter', { target: innerEl, relatedTarget: null });
  context.dispatchEvent(peNull);
  assert.equal(peNull.defaultPrevented, true);

  const peInner = makeEvent('pointerenter', { target: innerEl, relatedTarget: context.document.body });
  context.dispatchEvent(peInner);
  assert.equal(peInner.defaultPrevented, false);

  const poNull = makeEvent('pointerout', { target: innerEl, relatedTarget: null });
  context.dispatchEvent(poNull);
  assert.equal(poNull.defaultPrevented, true);

  const poInner = makeEvent('pointerout', { target: innerEl, relatedTarget: context.document.body });
  context.dispatchEvent(poInner);
  assert.equal(poInner.defaultPrevented, false);

  // mozvisibilitychange & prerenderingchange
  const mozVis = makeEvent('mozvisibilitychange', { target: context.document });
  context.dispatchEvent(mozVis);
  assert.equal(mozVis.defaultPrevented, true);

  const preEv = makeEvent('prerenderingchange', { target: context.document });
  context.dispatchEvent(preEv);
  assert.equal(preEv.defaultPrevented, true);

  // freeze / resume
  const freezeEv = makeEvent('freeze', { target: context.document });
  context.dispatchEvent(freezeEv);
  assert.equal(freezeEv.defaultPrevented, true);

  const resumeEv = makeEvent('resume', { target: context.document });
  context.dispatchEvent(resumeEv);
  assert.equal(resumeEv.defaultPrevented, true);
});

test('main.js: PerformanceObserver & PerformanceNavigationTiming.activationStart', () => {
  const { context, perfObserverInstances } = createMainEnv();

  const visEntries = context.performance.getEntriesByType('visibility-state');
  assert.equal(visEntries.length, 2);
  assert.ok(visEntries.every(e => e.name === 'visible'));
  assert.equal(context.performance.getEntriesByName('hidden', 'visibility-state').length, 0);

  let observedList = null;
  const obs = new context.PerformanceObserver(list => {
    observedList = list;
  });
  obs.observe({ type: 'visibility-state' });
  perfObserverInstances[0].trigger([
    { entryType: 'visibility-state', name: 'hidden', startTime: 50 },
    { entryType: 'mark', name: 'm1', startTime: 60 }
  ]);

  assert.ok(observedList);
  assert.equal(observedList.getEntries().length, 2);
  assert.equal(observedList.getEntries()[0].name, 'visible');
  assert.equal(observedList.getEntriesByName('hidden', 'visibility-state').length, 0);

  const navTiming = Object.create(context.PerformanceNavigationTiming.prototype);
  assert.equal(navTiming.activationStart, 0);
});

test('main.js: WakeLock spoofing and auto-re-request on visible', async () => {
  const { context, realState, wakeLockRequests, wakeLockSentinels } = createMainEnv();

  const sentinel = await context.navigator.wakeLock.request('screen');
  assert.equal(wakeLockRequests.length, 1);

  // Hide tab and fire sentinel release
  realState.hidden = true;
  const relEv = makeEvent('release');
  wakeLockSentinels[0].released = true;
  wakeLockSentinels[0].dispatchEvent(relEv);

  assert.equal(relEv.defaultPrevented, true);
  assert.equal(sentinel.released, false);

  // Tab becomes visible again -> visibilitychange triggers auto-re-request before blocking page listeners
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

test('main.js: IdleDetector spoofing', async () => {
  const { context, realState, idleInstances } = createMainEnv();

  assert.equal(await context.IdleDetector.requestPermission(), 'granted');

  const detector = new context.IdleDetector();
  assert.equal(detector.userState, 'active');
  assert.equal(detector.screenState, 'unlocked');

  realState.hidden = true;
  const changeEv = makeEvent('change');
  idleInstances[0].dispatchEvent(changeEv);
  assert.equal(changeEv.defaultPrevented, true);
});

test('main.js: rAF ID Map across visible<->hidden transitions', async () => {
  const { context, realState, rafQueue, cancelledRealRafs } = createMainEnv();

  // 1. Scheduled while visible, cancelled while hidden -> cancels real rAF
  realState.hidden = false;
  let ran1 = false;
  const id1 = context.requestAnimationFrame(() => { ran1 = true; });
  assert.equal(rafQueue.size, 1);

  realState.hidden = true;
  context.cancelAnimationFrame(id1);
  assert.equal(cancelledRealRafs.length, 1);
  assert.equal(rafQueue.size, 0);
  assert.equal(ran1, false);

  // 2. Scheduled while hidden (setTimeout), cancelled while visible -> clears timer
  let ran2 = false;
  const id2 = context.requestAnimationFrame(() => { ran2 = true; });
  realState.hidden = false;
  context.cancelAnimationFrame(id2);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(ran2, false);
});

test('main.js: navigation push/replace/reload blocking when hidden', () => {
  const { context, realState, navObj } = createMainEnv();
  realState.hidden = true;

  for (const navigationType of ['push', 'replace', 'reload']) {
    const ev = makeEvent('navigate', {
      navigationType,
      cancelable: true,
      destination: { url: 'https://example.com/next' }
    });
    navObj.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, true, `${navigationType} should be prevented`);
  }

  // Non-cancelable navigate falls back to beforeunload guard
  const nonCancelable = makeEvent('navigate', {
    navigationType: 'push',
    cancelable: false,
    destination: { url: 'https://example.com/non-cancel' }
  });
  navObj.dispatchEvent(nonCancelable);

  const beforeUnload = makeEvent('beforeunload', { returnValue: '' });
  context.dispatchEvent(beforeUnload);
  assert.equal(beforeUnload.defaultPrevented, true);
  assert.equal(beforeUnload.returnValue, 'no');
});

test('options/index.js: empty host list filtering and policies plain-object validation', async () => {
  const elements = new Map();
  const makeEl = (id, props = {}) => {
    const et = makeEventTarget();
    const el = {
      id,
      checked: false,
      value: '',
      textContent: '',
      classList: { add() {}, remove() {} },
      dataset: {},
      hasAttribute: () => false,
      addEventListener: et.addEventListener.bind(et),
      dispatchEvent: et.dispatchEvent.bind(et),
      ...props
    };
    elements.set(id, el);
    return el;
  };

  for (const id of [
    'aggressive', 'blur', 'focus', 'redirect', 'visibility', 'pointercapture',
    'fullscreen', 'lifecycle', 'wakelock', 'pip', 'timers', 'network', 'iframes', 'mouseleave', 'mouseout',
    'log', 'faqs', 'badge', 'reload', 'all-sites'
  ]) {
    makeEl(id, { checked: true });
  }
  const hostsEl = makeEl('hosts', { value: ' , example.com ,  , ' });
  const policiesEl = makeEl('policies', { value: '' });
  const toastEl = makeEl('toast');
  const saveEl = makeEl('save');
  makeEl('redirect-container');
  makeEl('reset');
  makeEl('support');
  makeEl('report');
  makeEl('test');

  const validateCalls = [];
  let savedPrefs = null;
  const docTarget = makeEventTarget();

  const optCtx = {
    document: {
      getElementById: id => elements.get(id),
      querySelectorAll: () => [],
      addEventListener: docTarget.addEventListener.bind(docTarget)
    },
    window: {},
    chrome: {
      storage: {
        local: {
          get(defaults, cb) {
            cb(defaults);
          },
          set(prefs) {
            savedPrefs = prefs;
            return Promise.resolve();
          }
        }
      },
      runtime: {
        sendMessage(msg) {
          if (msg.method === 'validate') {
            validateCalls.push(msg.hosts);
            return Promise.resolve('');
          }
          return Promise.resolve();
        },
        getManifest: () => ({ homepage_url: 'https://example.com' })
      },
      tabs: { create() {} }
    },
    console,
    setTimeout,
    clearTimeout
  };
  vm.createContext(optCtx);
  vm.runInContext(OPTIONS_SRC, optCtx, { filename: 'v3/data/options/index.js' });

  // 1. Invalid policies (array, null, primitive)
  for (const bad of ['[]', 'null', '123', '"str"']) {
    policiesEl.value = bad;
    savedPrefs = null;
    saveEl.dispatchEvent(makeEvent('click'));
    await new Promise(r => setTimeout(r, 10));
    assert.equal(toastEl.textContent, 'Policies Error: JSON must be a plain object');
    assert.equal(savedPrefs, null);
  }

  // 2. Valid policies + empty host entries filtered out
  policiesEl.value = '{"docs.google.com":["blur"]}';
  hostsEl.value = ' , example.com ,  , ';
  validateCalls.length = 0;
  saveEl.dispatchEvent(makeEvent('click'));
  await new Promise(r => setTimeout(r, 10));

  assert.deepEqual(JSON.parse(JSON.stringify(validateCalls)), [['example.com'], ['example.com']]);
  assert.deepEqual(JSON.parse(JSON.stringify(savedPrefs.hosts)), ['example.com']);
  assert.deepEqual(JSON.parse(JSON.stringify(savedPrefs.policies)), { 'docs.google.com': ['blur'] });
  assert.equal(toastEl.textContent, 'Options saved');
});

test('worker.js: activate() dirty-flag re-run and unique validate() IDs', async () => {
  let resolveUnregister;
  let unregisterCount = 0;
  const registeredCalls = [];
  const unregisteredIds = [];
  let storageOnChanged = null;

  const workerCtx = {
    console,
    crypto: globalThis.crypto,
    URL,
    Date,
    Math,
    Promise,
    navigator: { webdriver: true },
    chrome: {
      i18n: { getMessage: key => key },
      storage: {
        local: {
          get(defaults, cb) {
            cb({ ...defaults, enabled: true, hosts: ['example.com'] });
          },
          set() {}
        },
        onChanged: {
          addListener(fn) {
            storageOnChanged = fn;
          }
        }
      },
      scripting: {
        unregisterContentScripts(arg) {
          if (arg && arg.ids) {
            unregisteredIds.push(...arg.ids);
            return Promise.resolve();
          }
          unregisterCount++;
          if (unregisterCount === 1) {
            return new Promise(r => { resolveUnregister = r; });
          }
          return Promise.resolve();
        },
        registerContentScripts(scripts) {
          registeredCalls.push(scripts.map(s => s.id));
          return Promise.resolve();
        },
        executeScript() {
          return Promise.resolve([]);
        }
      },
      action: {
        setBadgeText() {},
        setBadgeBackgroundColor() {},
        setTitle() {},
        setIcon() {},
        onClicked: { addListener() {} }
      },
      tabs: { query() {}, reload() {}, create() {} },
      runtime: {
        onStartup: { addListener() {} },
        onInstalled: { addListener() {} },
        onMessage: { addListener() {} },
        setUninstallURL() {},
        getManifest: () => ({ homepage_url: 'https://example.com', name: 'Test', version: '0.4.8' })
      },
      windows: { getCurrent() {}, create() {} },
      management: { getSelf() {} },
      declarativeNetRequest: { updateDynamicRules: () => Promise.resolve() }
    }
  };
  vm.createContext(workerCtx);
  vm.runInContext(WORKER_SRC, workerCtx, { filename: 'v3/worker.js' });

  // Trigger first activate() which pauses on unregisterContentScripts()
  storageOnChanged({ hosts: { newValue: ['example.com'] } });
  assert.equal(unregisterCount, 1);

  // Trigger second activate() while busy -> should set dirty=true without calling unregister yet
  storageOnChanged({ hosts: { newValue: ['example.org'] } });
  assert.equal(unregisterCount, 1);

  // Resolve first unregister -> dirty flag causes second run automatically
  resolveUnregister();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(unregisterCount, 2);

  // Concurrent validate() calls produce unique test-<uuid> IDs
  registeredCalls.length = 0;
  unregisteredIds.length = 0;
  await Promise.all([
    vm.runInContext('validate(["a.com"])', workerCtx),
    vm.runInContext('validate(["b.com"])', workerCtx)
  ]);

  assert.equal(registeredCalls.length, 2);
  const [idA] = registeredCalls[0];
  const [idB] = registeredCalls[1];
  assert.match(idA, /^test-/);
  assert.match(idB, /^test-/);
  assert.notEqual(idA, idB);
  assert.deepEqual(unregisteredIds.sort(), [idA, idB].sort());
});

test('main.js: skips disallowed unload addEventListener under Permissions Policy', () => {
  const calls = [];
  let vmWin;
  const { context } = createMainEnv({
    onProtoAddEventListener(type) {
      calls.push([this === vmWin ? 'win' : 'doc', type]);
    }
  });
  vmWin = vm.runInContext('window', context);
  let unloadAllowed = false;
  context.document.permissionsPolicy = {
    allowsFeature: name => (name === 'unload' ? unloadAllowed : true)
  };

  const fn = () => {};
  context.EventTarget.prototype.addEventListener.call(vmWin, 'unload', fn);
  context.EventTarget.prototype.addEventListener.call(context.document, 'unload', fn);
  assert.deepEqual(calls, []);

  unloadAllowed = true;
  context.EventTarget.prototype.addEventListener.call(vmWin, 'unload', fn);
  assert.deepEqual(calls, [['win', 'unload']]);
});

test('worker.js: MAIN_SCRIPTS in activate() and applyNow() match test/run.test.mjs', async () => {
  const registeredScripts = [];
  const executedCalls = [];

  const workerCtx = {
    console,
    crypto: globalThis.crypto,
    URL,
    Date,
    Math,
    Promise,
    navigator: { webdriver: true },
    chrome: {
      i18n: { getMessage: key => key },
      storage: {
        local: {
          get(defaults, cb) {
            cb({ ...defaults, enabled: true, hosts: ['example.com'] });
          },
          set() {}
        },
        onChanged: { addListener() {} }
      },
      scripting: {
        unregisterContentScripts() {
          return Promise.resolve();
        },
        registerContentScripts(scripts) {
          registeredScripts.push(...scripts);
          return Promise.resolve();
        },
        executeScript(arg) {
          executedCalls.push(arg);
          return Promise.resolve([]);
        }
      },
      action: {
        setBadgeText() {},
        setBadgeBackgroundColor() {},
        setTitle() {},
        setIcon() {},
        onClicked: { addListener() {} }
      },
      tabs: { query() {}, reload() {}, create() {} },
      runtime: {
        onStartup: { addListener() {} },
        onInstalled: { addListener() {} },
        onMessage: { addListener() {} },
        setUninstallURL() {},
        getManifest: () => ({ homepage_url: 'https://example.com', name: 'Test', version: '0.4.8' })
      },
      windows: { getCurrent() {}, create() {} },
      management: { getSelf() {} },
      declarativeNetRequest: { updateDynamicRules: () => Promise.resolve() }
    }
  };
  vm.createContext(workerCtx);
  vm.runInContext(WORKER_SRC, workerCtx, { filename: 'v3/worker.js' });

  const workerMainScripts = JSON.parse(JSON.stringify(vm.runInContext('MAIN_SCRIPTS', workerCtx)));
  assert.deepEqual(workerMainScripts, MAIN_SCRIPTS);

  await vm.runInContext('activate()', workerCtx);
  await new Promise(r => setTimeout(r, 10));
  const mainEntry = registeredScripts.find(s => s.id === 'main');
  assert.ok(mainEntry);
  assert.deepEqual(JSON.parse(JSON.stringify(mainEntry.js)), MAIN_SCRIPTS);

  await vm.runInContext('applyNow(123)', workerCtx);
  const mainExec = executedCalls.find(c => c.world === 'MAIN');
  assert.ok(mainExec);
  assert.deepEqual(JSON.parse(JSON.stringify(mainExec.files)), MAIN_SCRIPTS);
});

test('main.js: patchRealm lazily patches child realms (iframe contentWindow / contentDocument / window.open)', () => {
  const makeChildRealm = () => {
    const childWinTarget = makeEventTarget();
    class ChildDocument {}
    Object.defineProperties(ChildDocument.prototype, {
      visibilityState: { enumerable: true, configurable: true, get() { return 'hidden'; } },
      hidden: { enumerable: true, configurable: true, get() { return true; } }
    });
    ChildDocument.prototype.hasFocus = () => false;

    const childDoc = Object.create(ChildDocument.prototype);
    childDoc.documentElement = { tagName: 'HTML' };
    childDoc.body = { tagName: 'BODY' };

    const childWin = {
      Document: ChildDocument,
      document: childDoc,
      Function,
      addEventListener: childWinTarget.addEventListener.bind(childWinTarget),
      removeEventListener: childWinTarget.removeEventListener.bind(childWinTarget),
      dispatchEvent: childWinTarget.dispatchEvent.bind(childWinTarget)
    };
    childDoc.defaultView = childWin;
    return { childWin, childDoc };
  };

  const iframeRealm = makeChildRealm();
  const docRealm = makeChildRealm();
  const openRealm = makeChildRealm();

  const { context } = createMainEnv({
    setupContext(ctx) {
      Object.defineProperty(ctx.HTMLIFrameElement.prototype, 'contentWindow', {
        configurable: true,
        enumerable: true,
        get() {
          return iframeRealm.childWin;
        }
      });
      Object.defineProperty(ctx.HTMLIFrameElement.prototype, 'contentDocument', {
        configurable: true,
        enumerable: true,
        get() {
          return docRealm.childDoc;
        }
      });
      ctx.open = () => openRealm.childWin;
    }
  });
  iframeRealm.childWin.top = context.window;
  docRealm.childWin.top = context.window;
  openRealm.childWin.top = context.window;

  assert.equal(iframeRealm.childDoc.visibilityState, 'hidden');
  assert.equal(iframeRealm.childDoc.hidden, true);
  assert.equal(iframeRealm.childDoc.hasFocus(), false);

  const iframe = Object.create(context.HTMLIFrameElement.prototype);
  assert.equal(iframe.contentWindow, iframeRealm.childWin);
  assert.equal(iframeRealm.childDoc.visibilityState, 'visible');
  assert.equal(iframeRealm.childDoc.hidden, false);
  assert.equal(iframeRealm.childDoc.hasFocus(), true);

  assert.equal(iframe.contentDocument, docRealm.childDoc);
  assert.equal(docRealm.childDoc.visibilityState, 'visible');
  assert.equal(docRealm.childDoc.hidden, false);
  assert.equal(docRealm.childDoc.hasFocus(), true);

  assert.equal(context.open('about:blank'), openRealm.childWin);
  assert.equal(openRealm.childDoc.visibilityState, 'visible');
  assert.equal(openRealm.childDoc.hidden, false);
  assert.equal(openRealm.childDoc.hasFocus(), true);
});

/* ------------------------------------------------------------------ */
/* Regression tests (robustness pass)                                  */
/* ------------------------------------------------------------------ */

const delay = (ms = 20) => new Promise(r => setTimeout(r, ms));

/* completes the main.js handshake from the test side and delivers prefs */
const setPrefs = async (context, prefs) => {
  const ch = new UnrefMessageChannel();
  context.postMessage({ __lwysCtv: true }, '*', [ch.port2]);
  ch.port1.postMessage({ type: 'prefs', prefs: { enabled: true, ...prefs } });
  await delay();
  return ch.port1;
};

test('lifecycle.js: visibilitychange hook runs even though visibility blocks the event', () => {
  const meta = {
    attrs: { content: '5; url=/next' },
    hasAttribute(n) { return n in this.attrs; },
    getAttribute(n) { return this.attrs[n]; },
    setAttribute(n, v) { this.attrs[n] = v; },
    removeAttribute(n) { delete this.attrs[n]; }
  };
  const { context, realState, navObj } = createMainEnv({
    setupContext(ctx) {
      ctx.document.querySelectorAll = () => [meta];
    }
  });

  realState.hidden = true;
  context.dispatchEvent(makeEvent('visibilitychange', { target: context.document }));
  assert.equal(meta.hasAttribute('content'), false, 'meta refresh must be neutralized on hide');

  navObj.dispatchEvent(makeEvent('navigate', {
    navigationType: 'push',
    cancelable: false,
    destination: { url: 'https://example.com/x' }
  }));
  assert.equal(context._listenerCount('beforeunload'), 1);

  realState.hidden = false;
  context.dispatchEvent(makeEvent('visibilitychange', { target: context.document }));
  assert.equal(context._listenerCount('beforeunload'), 0, 'beforeunload guard must be removed on show');
});

test('events.js: same listener added for two suppressed types keeps per-type checks', async () => {
  const added = [];
  const { context } = createMainEnv({
    onProtoAddEventListener(type, fn) {
      added.push({ type, fn });
    }
  });
  await setPrefs(context, { visibility: false, lifecycle: true });

  let calls = 0;
  const listener = () => calls++;
  const add = context.EventTarget.prototype.addEventListener;
  add.call(context.document, 'freeze', listener);
  add.call(context.document, 'visibilitychange', listener);

  added.find(a => a.type === 'freeze').fn(makeEvent('freeze'));
  assert.equal(calls, 0, 'freeze is suppressed (lifecycle on)');
  added.find(a => a.type === 'visibilitychange').fn(makeEvent('visibilitychange'));
  assert.equal(calls, 1, 'visibilitychange is not suppressed (visibility off)');
});

test('fullscreen.js: fullscreen exit while hidden keeps the recorded element', async () => {
  const { context, realState } = createMainEnv();
  await setPrefs(context, { fullscreen: true });

  const el = { tagName: 'VIDEO' };
  realState.fullscreenElement = el;
  context.dispatchEvent(makeEvent('fullscreenchange', { target: context.document }));

  realState.hidden = true;
  realState.fullscreenElement = null;
  const ev = makeEvent('fullscreenchange', { target: context.document });
  context.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(context.document.fullscreenElement, el);
  assert.equal(context.document.fullscreen, true);
});

test('fullscreen.js: resize is only blocked while a fullscreen state is being spoofed', async () => {
  const { context, realState } = createMainEnv();
  await setPrefs(context, { fullscreen: true });

  realState.hidden = true;
  const r1 = makeEvent('resize', { target: context.window });
  context.dispatchEvent(r1);
  assert.equal(r1.defaultPrevented, false, 'not fullscreen -> resize passes');

  realState.hidden = false;
  realState.fullscreenElement = { tagName: 'DIV' };
  context.dispatchEvent(makeEvent('fullscreenchange', { target: context.document }));
  realState.hidden = true;
  const r2 = makeEvent('resize', { target: context.window });
  context.dispatchEvent(r2);
  assert.equal(r2.defaultPrevented, true, 'fullscreen spoofed -> resize blocked');
});

test('fullscreen.js: setting onchange on a spoofed MediaQueryList does not throw', async () => {
  let handler = null;
  const { context, realState } = createMainEnv({
    setupContext(ctx) {
      ctx.matchMedia = query => {
        const mql = { media: query, matches: false };
        Object.defineProperty(mql, 'onchange', {
          configurable: true,
          get() {
            if (this !== mql) {
              throw new TypeError('Illegal invocation');
            }
            return handler;
          },
          set(v) {
            if (this !== mql) {
              throw new TypeError('Illegal invocation');
            }
            handler = v;
          }
        });
        return mql;
      };
    }
  });
  await setPrefs(context, { fullscreen: true });
  realState.fullscreenElement = { tagName: 'DIV' };
  context.dispatchEvent(makeEvent('fullscreenchange', { target: context.document }));
  realState.hidden = true;

  const mql = context.matchMedia('(display-mode: fullscreen)');
  assert.equal(mql.matches, true);
  const fn = () => {};
  mql.onchange = fn;
  assert.equal(handler, fn);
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

test('visibility.js: getEntriesByName("hidden") without a type hides visibility-state entries', () => {
  const { context } = createMainEnv();
  assert.equal(context.performance.getEntriesByName('hidden').length, 0);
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

/* ---------- worker.js ---------- */

function createWorkerEnv(opts = {}) {
  const state = {
    prefs: { enabled: true, hosts: [], badge: true, reload: false, ...opts.prefs },
    sets: [],
    reloads: [],
    titles: [],
    badges: [],
    created: [],
    exec: [],
    netRules: [],
    registered: [],
    listeners: {}
  };
  const listen = name => ({ addListener(fn) { state.listeners[name] = fn; } });
  const ctx = {
    console: { log() {}, error() {}, info() {} },
    crypto: globalThis.crypto,
    URL,
    chrome: {
      i18n: { getMessage: key => key },
      storage: {
        local: {
          get(defaults, cb) {
            cb({ ...defaults, ...state.prefs });
          },
          set(p) {
            state.sets.push(JSON.parse(JSON.stringify(p)));
            Object.assign(state.prefs, p);
            return Promise.resolve();
          }
        },
        onChanged: listen('storage')
      },
      declarativeNetRequest: {
        updateDynamicRules: arg => {
          state.netRules.push(JSON.parse(JSON.stringify(arg)));
          return Promise.resolve();
        }
      },
      scripting: {
        unregisterContentScripts: () => Promise.resolve(),
        registerContentScripts: scripts => {
          state.registered.push(JSON.parse(JSON.stringify(scripts)));
          return Promise.resolve();
        },
        executeScript: opts.executeScript || (arg => {
          state.exec.push(arg);
          return Promise.resolve(opts.frames);
        })
      },
      action: {
        setBadgeText: opts.setBadgeText || (a => { state.badges.push(a.text); return Promise.resolve(); }),
        setBadgeBackgroundColor: () => Promise.resolve(),
        setTitle: a => { state.titles.push(a.title); return Promise.resolve(); },
        setIcon: () => Promise.resolve(),
        onClicked: listen('click')
      },
      tabs: {
        query: () => Promise.resolve([{ id: 1 }]),
        reload: id => { state.reloads.push(id); return Promise.resolve(); }
      },
      runtime: {
        onStartup: listen('startup'),
        onInstalled: { addListener(fn) { (state.listeners.installed ||= []).push(fn); } },
        onMessage: listen('message')
      },
      windows: {
        getCurrent: opts.getCurrent || (() => Promise.resolve({ left: 0, top: 0, width: 1000, height: 800 })),
        create: arg => { state.created.push(arg); return Promise.resolve(); }
      },
      ...opts.chrome
    }
  };
  vm.createContext(ctx);
  vm.runInContext(WORKER_SRC, ctx, { filename: 'v3/worker.js' });
  return { ctx, state };
}

test('worker.js: clicking with "*" in the list keeps "*" and shows the star note', async () => {
  const { state } = createWorkerEnv({
    prefs: { hosts: ['*'] },
    frames: [{ frameId: 0, result: { hostname: 'a.com', protected: true } }]
  });
  state.listeners.click({ id: 1, url: 'https://a.com/' });
  await delay();
  assert.ok(state.sets.every(s => s.hosts.includes('*')), 'never drops "*"');
  assert.deepEqual(JSON.parse(JSON.stringify(state.prefs.hosts)), ['*']);
  assert.ok(state.titles.some(t => t.includes('title_star_note')));
});

test('worker.js: legacy reload runs even when the host list does not change', async () => {
  const { state } = createWorkerEnv({
    prefs: { hosts: [], reload: true },
    frames: [{ frameId: 0, result: { hostname: 'a.com', protected: true } }]
  });
  state.listeners.click({ id: 7, url: 'https://a.com/' });
  await delay();
  assert.deepEqual(state.reloads, [7]);
});

test('worker.js: applyNow injects MAIN before ISOLATED', async () => {
  const order = [];
  let releaseMain;
  const { ctx } = createWorkerEnv({
    executeScript(arg) {
      order.push(arg.world);
      if (arg.world === 'MAIN') {
        return new Promise(r => { releaseMain = r; });
      }
      return Promise.resolve([]);
    }
  });
  const p = vm.runInContext('applyNow(1)', ctx);
  await delay(5);
  assert.deepEqual(order, ['MAIN']);
  releaseMain([]);
  await p;
  assert.deepEqual(order, ['MAIN', 'ISOLATED']);
});

test('worker.js: click survives executeScript resolving to nothing', async () => {
  const { state } = createWorkerEnv({ frames: undefined });
  state.listeners.click({ id: 1, url: 'https://a.com/' });
  await delay();
  assert.ok(state.badges.length > 0, 'something is painted instead of throwing');
});

test('worker.js: paint swallows rejections for closed tabs', async () => {
  const unhandled = [];
  const onUnhandled = e => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    const { ctx } = createWorkerEnv({
      setBadgeText: () => Promise.reject(new Error('No tab with id: 1'))
    });
    vm.runInContext('paint(1, "x", [0, 0, 0, 255], "t")', ctx);
    await delay();
    assert.equal(unhandled.length, 0);
  }
  finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('worker.js: mode() still opens the guide when no window is available', async () => {
  const { state } = createWorkerEnv({
    prefs: { 'mode-displayed': false, hosts: [] },
    getCurrent: () => Promise.reject(new Error('No current window'))
  });
  for (const fn of state.listeners.installed) {
    fn({ reason: 'update' });
  }
  await delay();
  assert.equal(state.created.length, 1);
});

test('worker.js: validate message rejects non-array hosts', async () => {
  const { state } = createWorkerEnv();
  const reply = await new Promise((resolve, reject) => {
    try {
      state.listeners.message({ method: 'validate', hosts: 'a.com' }, {}, resolve);
    }
    catch (e) {
      reject(e);
    }
  });
  assert.equal(typeof reply, 'string');
  assert.ok(reply.length > 0);
});

/* ---------- options page ---------- */

function createOptionsEnv({ omit = [], validate = () => '' } = {}) {
  const elements = new Map();
  const makeEl = (id, props = {}) => {
    const et = makeEventTarget();
    const el = {
      id,
      checked: false,
      disabled: false,
      value: '',
      textContent: '',
      classList: { add() {}, remove() {} },
      dataset: {},
      hasAttribute: () => false,
      addEventListener: et.addEventListener.bind(et),
      dispatchEvent: et.dispatchEvent.bind(et),
      ...props
    };
    elements.set(id, el);
    return el;
  };
  const ids = [
    'aggressive', 'blur', 'focus', 'redirect', 'visibility', 'pointercapture',
    'fullscreen', 'lifecycle', 'wakelock', 'pip', 'timers', 'network', 'iframes', 'mouseleave', 'mouseout',
    'log', 'badge', 'reload', 'all-sites', 'hosts', 'policies', 'toast', 'save',
    'redirect-container', 'reset', 'test', 'support', 'report'
  ];
  for (const id of ids) {
    if (!omit.includes(id)) {
      makeEl(id);
    }
  }
  const state = { saved: null, defaults: null };
  const docTarget = makeEventTarget();
  const ctx = {
    document: {
      getElementById: id => elements.get(id),
      querySelectorAll: () => [],
      addEventListener: docTarget.addEventListener.bind(docTarget)
    },
    window: {},
    chrome: {
      storage: {
        local: {
          get(defaults, cb) {
            state.defaults = defaults;
            cb(defaults);
          },
          set(prefs) {
            state.saved = JSON.parse(JSON.stringify(prefs));
            return Promise.resolve();
          }
        }
      },
      runtime: {
        sendMessage(msg) {
          return Promise.resolve(msg.method === 'validate' ? validate(msg.hosts) : undefined);
        },
        getManifest: () => ({})
      },
      tabs: { create() {} }
    },
    console: { error() {}, info() {}, log() {} },
    setTimeout,
    clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(OPTIONS_SRC, ctx, { filename: 'v3/data/options/index.js' });
  const save = async () => {
    elements.get('save').dispatchEvent(makeEvent('click'));
    await delay();
  };
  return { el: id => elements.get(id), state, save };
}

test('options: loads without the removed Support/Report buttons', () => {
  assert.doesNotThrow(() => createOptionsEnv({ omit: ['support', 'report'] }));
});

test('options: hosts split on newlines/spaces, lowercased and deduped', async () => {
  const env = createOptionsEnv({ omit: ['support', 'report'] });
  env.el('hosts').value = 'Example.com\nexample.com,  b.com\n\n';
  await env.save();
  assert.deepEqual(env.state.saved.hosts, ['example.com', 'b.com']);
});

test('options: rejected hosts are reported in the saved message', async () => {
  const env = createOptionsEnv({
    omit: ['support', 'report'],
    validate: hosts => (hosts.includes('bad.com') ? 'Invalid host' : '')
  });
  env.el('hosts').value = 'good.com, bad.com';
  await env.save();
  assert.deepEqual(env.state.saved.hosts, ['good.com']);
  assert.match(env.el('toast').textContent, /saved/i);
  assert.match(env.el('toast').textContent, /bad\.com/);
});

test('options: policy values must be arrays of known keys', async () => {
  const env = createOptionsEnv({ omit: ['support', 'report'] });
  for (const bad of ['{"a.com":"blur"}', '{"a.com":["nope"]}', '{"a.com":[1]}']) {
    env.state.saved = null;
    env.el('policies').value = bad;
    await env.save();
    assert.equal(env.state.saved, null, `${bad} must not be saved`);
    assert.match(env.el('toast').textContent, /Policies Error/);
  }
  env.el('policies').value = '{"a.com":["blur","focus"]}';
  await env.save();
  assert.deepEqual(env.state.saved.policies, { 'a.com': ['blur', 'focus'] });
});

test('options: redirect checkbox is disabled when the Navigation API is missing', () => {
  const env = createOptionsEnv({ omit: ['support', 'report'] });
  assert.equal(env.el('redirect').disabled, true);
});

test('defaults agree across main.js, isolated.js and the options page', () => {
  const mainSrc = readV3('data/inject/main.js');
  const literal = mainSrc.match(/const prefs = (\{[\s\S]*?\});/)[1];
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

test('media.js: WakeLock release is a stable function', async () => {
  const { context } = createMainEnv();
  const lock = await context.navigator.wakeLock.request('screen');
  assert.equal(lock.release, lock.release);
});

test('options POLICY_KEYS match isolated.js PREF_KEYS', () => {
  const isoKeys = vm.runInNewContext(ISOLATED_SRC.match(/const PREF_KEYS = (\[[\s\S]*?\]);/)[1]);
  const optKeys = vm.runInNewContext(OPTIONS_SRC.match(/const POLICY_KEYS = (\[[\s\S]*?\]);/)[1]);
  assert.deepEqual([...optKeys].sort(), [...isoKeys].sort());
});

test('worker.js: star click on an unprotected page injects now', async () => {
  const { state } = createWorkerEnv({
    prefs: { hosts: ['*'] },
    frames: [{ frameId: 0, result: { hostname: 'a.com', protected: false } }]
  });
  state.listeners.click({ id: 1, url: 'https://a.com/' });
  await delay();
  assert.ok(state.exec.some(c => c.world === 'MAIN' && c.files), 'applyNow ran');
  assert.deepEqual(JSON.parse(JSON.stringify(state.prefs.hosts)), ['*']);
});

test('worker.js: star click with the extension disabled paints OFF', async () => {
  const { state } = createWorkerEnv({
    prefs: { hosts: ['*'], enabled: false },
    frames: [{ frameId: 0, result: { hostname: 'a.com', protected: true } }]
  });
  state.listeners.click({ id: 1, url: 'https://a.com/' });
  await delay();
  assert.equal(state.badges.at(-1), 'OFF');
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

/* ------------------------------------------------------------------ */
/* Event coverage: element focus, mouseover, non-DOM targets, timers   */
/* ------------------------------------------------------------------ */

test('focus.js: element blur/focusout caused by the window losing focus are blocked', () => {
  const { context, realState } = createMainEnv();
  const input = { tagName: 'INPUT' };
  realState.hasFocus = false;
  for (const type of ['blur', 'focusout']) {
    const ev = makeEvent(type, { target: input, relatedTarget: null });
    context.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, true, `${type} on the element`);
  }
});

test('focus.js: element focus/focusin caused by the window regaining focus are blocked', async () => {
  const { context, realState } = createMainEnv();
  const vmWin = vm.runInContext('window', context);
  const input = { tagName: 'INPUT' };

  realState.hasFocus = false;
  context.dispatchEvent(makeEvent('blur', { target: vmWin }));
  realState.hasFocus = true;
  context.dispatchEvent(makeEvent('focus', { target: vmWin }));
  for (const type of ['focus', 'focusin']) {
    const ev = makeEvent(type, { target: input, relatedTarget: null });
    context.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, true, `${type} on regain`);
  }

  await delay(5);
  const later = makeEvent('focus', { target: input, relatedTarget: null });
  context.dispatchEvent(later);
  assert.equal(later.defaultPrevented, false, 'a later first focus in the page passes');
});

test('focus.js: in-page focus moves are not blocked', () => {
  const { context } = createMainEnv();
  const a = { tagName: 'INPUT' };
  const b = { tagName: 'INPUT' };
  for (const [type, target, relatedTarget] of [
    ['blur', a, b], ['focusout', a, b], ['focus', b, a], ['focusin', b, a], ['focus', a, null]
  ]) {
    const ev = makeEvent(type, { target, relatedTarget });
    context.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, false, `${type} relatedTarget=${relatedTarget && 'el'}`);
  }
});

test('mouse.js: mouseover/pointerover re-entering the window after leaving it are blocked', () => {
  const { context } = createMainEnv();
  const el = { tagName: 'DIV' };
  for (const [outType, overType] of [['mouseout', 'mouseover'], ['pointerout', 'pointerover']]) {
    context.dispatchEvent(makeEvent(outType, { target: el, relatedTarget: null, pointerType: 'mouse' }));
    const back = makeEvent(overType, { target: el, relatedTarget: null, pointerType: 'mouse' });
    context.dispatchEvent(back);
    assert.equal(back.defaultPrevented, true, `${overType} coming back`);
    const inside = makeEvent(overType, { target: context.document.body, relatedTarget: el });
    context.dispatchEvent(inside);
    assert.equal(inside.defaultPrevented, false, `${overType} inside the page`);
  }
});

test('mouse.js: the first hover after load and touch pointers are not blocked', () => {
  const { context } = createMainEnv();
  const el = { tagName: 'DIV' };
  for (const type of ['mouseover', 'pointerover']) {
    const first = makeEvent(type, { target: el, relatedTarget: null, pointerType: 'mouse' });
    context.dispatchEvent(first);
    assert.equal(first.defaultPrevented, false, `first ${type}`);
  }
  context.dispatchEvent(makeEvent('pointerout', { target: el, relatedTarget: null, pointerType: 'touch' }));
  const tap = makeEvent('pointerover', { target: el, relatedTarget: null, pointerType: 'touch' });
  context.dispatchEvent(tap);
  assert.equal(tap.defaultPrevented, false, 'touch pointerover');
});

test('focus.js: focus moving into a child frame and back is not blocked', () => {
  const { context, realState } = createMainEnv();
  const vmWin = vm.runInContext('window', context);
  const input = { tagName: 'INPUT' };
  realState.hasFocus = true; // the focused frame is a descendant, so the document keeps focus
  context.dispatchEvent(makeEvent('blur', { target: vmWin }));
  const out = makeEvent('blur', { target: input, relatedTarget: null });
  context.dispatchEvent(out);
  assert.equal(out.defaultPrevented, false, 'element blur when clicking into an iframe');
  context.dispatchEvent(makeEvent('focus', { target: vmWin }));
  const back = makeEvent('focus', { target: input, relatedTarget: null });
  context.dispatchEvent(back);
  assert.equal(back.defaultPrevented, false, 'element focus when coming back from the iframe');
});

/* captures what reaches the native EventTarget.prototype.addEventListener */
const createCapturingEnv = (options = {}) => {
  const added = [];
  const env = createMainEnv({
    ...options,
    onProtoAddEventListener(type, fn) {
      added.push({ self: this, type, fn });
    }
  });
  const add = (target, type, listener) => {
    env.context.EventTarget.prototype.addEventListener.call(target, type, listener);
    return added.filter(a => a.self === target && a.type === type).at(-1).fn;
  };
  return { ...env, add };
};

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

test('events.js: one listener on document and on an XRSession keeps separate checks', async () => {
  const { context, realState, add } = createCapturingEnv();
  await setPrefs(context, { visibility: false });
  realState.hidden = true;
  let calls = 0;
  const listener = () => calls++;
  const xrFn = add(Object.create(context.XRSession.prototype), 'visibilitychange', listener);
  const docFn = add(context.document, 'visibilitychange', listener);
  xrFn(makeEvent('visibilitychange'));
  assert.equal(calls, 0, 'XRSession: aggressive + hidden -> suppressed');
  docFn(makeEvent('visibilitychange'));
  assert.equal(calls, 1, 'document: visibility off -> delivered');
});

test('events.js: handleEvent object listeners are wrapped too', () => {
  const { context, add } = createCapturingEnv();
  let calls = 0;
  const obj = { handleEvent() { calls++; } };
  const fn = add(context.document, 'visibilitychange', obj);
  assert.equal(typeof fn, 'function', 'a wrapper was registered instead of the object');
  fn(makeEvent('visibilitychange'));
  assert.equal(calls, 0, 'visibility on -> suppressed');
});

/* a Worker mock that really runs the worker source in its own vm context */
const installMockWorker = (ctx, { throwOnCreate = false, errorAsync = false } = {}) => {
  const stats = { created: 0, sets: [], clears: [] };
  const blobs = new Map();
  ctx.Blob = class {
    constructor(parts) {
      this.text = parts.join('');
    }
  };
  ctx.URL = {
    createObjectURL(blob) {
      const url = 'blob:mock/' + blobs.size;
      blobs.set(url, blob);
      return url;
    },
    revokeObjectURL() {}
  };
  ctx.Worker = class {
    constructor(url) {
      if (throwOnCreate) {
        throw new Error('Refused by Content Security Policy');
      }
      stats.created++;
      stats.instance = this;
      const self = this;
      const wctx = {
        setTimeout: (f, d) => setTimeout(f, d).unref(),
        setInterval: (f, d) => setInterval(f, d).unref(),
        clearTimeout,
        clearInterval,
        postMessage: data => setImmediate(() => self.onmessage && self.onmessage({ data }))
      };
      vm.createContext(wctx);
      vm.runInContext(blobs.get(url).text, wctx);
      this._wctx = wctx;
      if (errorAsync) {
        setImmediate(() => this.onerror && this.onerror(new Error('worker failed to start')));
      }
    }
    postMessage(msg) {
      (msg.cmd === 'set' ? stats.sets : stats.clears).push(msg.id);
      if (!errorAsync) {
        setImmediate(() => this._wctx.onmessage({ data: msg }));
      }
    }
    terminate() {}
  };
  return stats;
};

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

/* ---------- third-party data requests and third-party iframes ---------- */

const lastOf = list => list[list.length - 1];

const activateWorker = async prefs => {
  const { ctx, state } = createWorkerEnv({ prefs });
  vm.runInContext('activate()', ctx);
  await delay();
  return state;
};

test('worker.js: blocks third-party data requests from listed sites', async () => {
  const state = await activateWorker({ hosts: ['abc.com', '*.x.com', 'x.com'], network: true });
  const update = lastOf(state.netRules);
  assert.deepEqual(update.removeRuleIds, [1]);
  assert.equal(update.addRules.length, 1);
  const [rule] = update.addRules;
  assert.deepEqual(rule.action, { type: 'block' });
  assert.equal(rule.condition.domainType, 'thirdParty');
  assert.deepEqual(rule.condition.resourceTypes, ['xmlhttprequest', 'ping', 'websocket', 'webtransport']);
  assert.deepEqual(rule.condition.initiatorDomains, ['abc.com', 'x.com']);
  assert.equal('excludedInitiatorDomains' in rule.condition, false);
});

test('worker.js: "*" blocks third-party data requests from every site', async () => {
  const state = await activateWorker({ hosts: ['*'], network: true });
  const [rule] = lastOf(state.netRules).addRules;
  assert.equal('initiatorDomains' in rule.condition, false);
});

test('worker.js: the network rule is removed when off, disabled or the list is empty', async () => {
  for (const prefs of [
    { hosts: ['abc.com'] },
    { hosts: ['abc.com'], network: false },
    { hosts: ['abc.com'], network: true, enabled: false },
    { hosts: [], network: true }
  ]) {
    const update = lastOf((await activateWorker(prefs)).netRules);
    assert.deepEqual(update, { removeRuleIds: [1], addRules: [] }, JSON.stringify(prefs));
  }
});

test('worker.js: a "network" policy exempts that site from the network rule', async () => {
  const state = await activateWorker({
    hosts: ['abc.com', 'def.com'],
    network: true,
    policies: { '*.DEF.COM': ['network'], 'ghi.com': ['blur'] }
  });
  const [rule] = lastOf(state.netRules).addRules;
  assert.deepEqual(rule.condition.excludedInitiatorDomains, ['def.com']);
});

test('worker.js: DNR handles wildcard "*" policy, invalid hosts, and DNR rejection gracefully', async () => {
  const starPolicy = await activateWorker({
    hosts: ['abc.com'],
    network: true,
    policies: { '*': ['network'] }
  });
  assert.deepEqual(lastOf(starPolicy.netRules), { removeRuleIds: [1], addRules: [] });

  const badHosts = await activateWorker({
    hosts: ['bad*host', 'a..b'],
    network: true
  });
  assert.deepEqual(lastOf(badHosts.netRules), { removeRuleIds: [1], addRules: [] });

  let calls = 0;
  const { ctx, state } = createWorkerEnv({
    prefs: { hosts: ['abc.com'], network: true },
    chrome: {
      declarativeNetRequest: {
        updateDynamicRules(arg) {
          state.netRules.push(JSON.parse(JSON.stringify(arg)));
          calls++;
          if (calls === 1 && arg.addRules.length) {
            return Promise.reject(new Error('Invalid domain'));
          }
          return Promise.resolve();
        }
      }
    }
  });
  vm.runInContext('activate()', ctx);
  await delay();
  assert.equal(state.netRules.length, 2);
  assert.deepEqual(lastOf(state.netRules), { removeRuleIds: [1], addRules: [] });
  assert.equal(state.badges.length, 0, 'DNR error must not paint error badge');
});

test('worker.js: changing network, iframes or policies re-applies the rules', async () => {
  const { state } = createWorkerEnv({ prefs: { hosts: ['abc.com'], network: true } });
  for (const key of ['network', 'iframes', 'policies']) {
    const before = state.netRules.length;
    state.listeners.storage({ [key]: { newValue: false } });
    await delay();
    assert.equal(state.netRules.length, before + 1, key);
  }
});

test('worker.js: third-party iframes get the frame-mode scripts in every frame but listed sites', async () => {
  const state = await activateWorker({ hosts: ['abc.com', '*.x.com'] });
  const scripts = lastOf(state.registered);
  assert.deepEqual(scripts.map(s => s.id), ['main', 'isolated', 'frames', 'frames-isolated']);
  const frames = scripts.find(s => s.id === 'frames');
  const framesIso = scripts.find(s => s.id === 'frames-isolated');
  for (const s of [frames, framesIso]) {
    assert.deepEqual(s.matches, ['*://*/*']);
    assert.deepEqual(s.excludeMatches, ['*://abc.com/*', '*://*.x.com/*']);
    assert.equal(s.allFrames, true);
    assert.equal(s.matchOriginAsFallback, true);
    assert.equal(s.runAt, 'document_start');
  }
  assert.equal(frames.world, 'MAIN');
  assert.deepEqual(frames.js, ['data/inject/frame.js', ...MAIN_SCRIPTS]);
  assert.equal(framesIso.world, 'ISOLATED');
  assert.deepEqual(framesIso.js, ['data/inject/frame-isolated.js', 'data/inject/isolated.js']);
});

test('worker.js: no frame-mode scripts with the option off or with "*"', async () => {
  for (const prefs of [{ hosts: ['abc.com'], iframes: false }, { hosts: ['*'] }]) {
    const scripts = lastOf((await activateWorker(prefs)).registered);
    assert.deepEqual(scripts.map(s => s.id), ['main', 'isolated'], JSON.stringify(prefs));
  }
});

test('manifest: declares declarativeNetRequestWithHostAccess', () => {
  const manifest = JSON.parse(readV3('manifest.json'));
  assert.ok(manifest.permissions.includes('declarativeNetRequestWithHostAccess'));
});

const frameEnv = ({ isTop }) => createMainEnv({
  setupContext(context) {
    if (!isTop) {
      context.top = {};
    }
    vm.runInContext('globalThis[Symbol.for("__lwys_ctv_frame__")] = true', context);
  }
});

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

/* runs isolated.js in frame mode against a main-world env; returns what it did */
const runFrameIsolated = ({ context, isTop, ancestors, prefs }) => {
  const sent = [];
  let posted = 0;
  const win = context ? context.window : { postMessage() {} };
  const isoCtx = {
    self: null,
    window: {
      postMessage(...args) {
        posted++;
        return win.postMessage(...args);
      }
    },
    location: { hostname: 'widget.com', ancestorOrigins: ancestors },
    parent: {},
    MessageChannel: UnrefMessageChannel,
    URL,
    crypto: globalThis.crypto,
    chrome: {
      storage: {
        local: { get(defaults, cb) { cb({ ...defaults, ...prefs }); } },
        onChanged: { addListener() {} }
      },
      runtime: {
        sendMessage(msg) {
          sent.push(msg);
          return Promise.resolve();
        }
      }
    }
  };
  isoCtx.self = isoCtx;
  isoCtx.window.top = isTop ? isoCtx.window : {};
  isoCtx.FRAME_MODE = true;
  vm.createContext(isoCtx);
  vm.runInContext(ISOLATED_SRC, isoCtx, { filename: 'v3/data/inject/isolated.js' });
  return { sent, posted: () => posted, isoCtx };
};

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

test('options: network defaults off, iframes defaults on, and both are saved', async () => {
  const env = createOptionsEnv({ omit: ['support', 'report'] });
  assert.equal(env.state.defaults.network, false);
  assert.equal(env.state.defaults.iframes, true);
  env.el('network').checked = true;
  env.el('iframes').checked = false;
  await env.save();
  assert.equal(env.state.saved.network, true);
  assert.equal(env.state.saved.iframes, false);
});

test('worker.js: action click toggles only top host and applyNow respects iframes', async () => {
  const frames = [
    { frameId: 0, result: { hostname: 'top.com', protected: false } },
    { frameId: 7, result: { hostname: 'widget.com', protected: false } }
  ];

  // 1. Enable top.com with iframes: true -> only top.com added, frame 7 gets frameMode
  const tpEnv = createWorkerEnv({ prefs: { hosts: ['youtube.com'], iframes: true }, frames });
  tpEnv.state.listeners.click({ id: 2, url: 'https://top.com/' });
  await delay();
  assert.deepEqual(lastOf(tpEnv.state.sets).hosts, ['youtube.com', 'top.com']);
  const directMain = tpEnv.state.exec.find(c => c.world === 'MAIN' && c.files?.includes('data/inject/main.js') && !c.files.includes('data/inject/frame.js'));
  const frameMain = tpEnv.state.exec.find(c => c.world === 'MAIN' && c.files?.includes('data/inject/frame.js'));
  assert.deepEqual([...directMain.target.frameIds], [0]);
  assert.deepEqual([...frameMain.target.frameIds], [7]);

  // 2. Enable top.com with iframes: false -> frame 7 is not injected
  const noIframeEnv = createWorkerEnv({ prefs: { hosts: [], iframes: false }, frames });
  noIframeEnv.state.listeners.click({ id: 3, url: 'https://top.com/' });
  await delay();
  assert.deepEqual(lastOf(noIframeEnv.state.sets).hosts, ['top.com']);
  assert.equal(noIframeEnv.state.exec.some(c => c.files?.includes('data/inject/frame.js')), false);

  // 3. Disable top.com -> youtube.com stays in hosts
  const offFrames = [
    { frameId: 0, result: { hostname: 'top.com', protected: true } },
    { frameId: 5, result: { hostname: 'youtube.com', protected: true } }
  ];
  const offEnv = createWorkerEnv({ prefs: { hosts: ['top.com', 'youtube.com'], iframes: true }, frames: offFrames });
  offEnv.state.listeners.click({ id: 4, url: 'https://top.com/' });
  await delay();
  assert.deepEqual(lastOf(offEnv.state.sets).hosts, ['youtube.com']);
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

  // setInterval returns native id (42) rather than tracking into worker-timers (1e9+)
  const iv = context.setInterval(() => {}, 10);
  assert.equal(iv, 42);
  assert.equal(workerConstructed, false);

  // inactive frameMode does not suppress unload addEventListener
  context.EventTarget.prototype.addEventListener.call(vmWin, 'unload', () => {});
  assert.deepEqual(calls, ['unload']);
});
