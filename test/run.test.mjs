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
          const sentinel = {
            type,
            released: false,
            addEventListener: et.addEventListener.bind(et),
            removeEventListener: et.removeEventListener.bind(et),
            dispatchEvent: et.dispatchEvent.bind(et)
          };
          wakeLockSentinels.push(sentinel);
          return Promise.resolve(sentinel);
        }
      }
    },
    setTimeout,
    clearTimeout,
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
    'fullscreen', 'lifecycle', 'wakelock', 'pip', 'mouseleave', 'mouseout',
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
      management: { getSelf() {} }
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
      management: { getSelf() {} }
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
