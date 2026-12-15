import vm from 'node:vm';
import { MAIN_SCRIPTS } from '../../v3/worker/rules/scripts.js';
import { readV3, UnrefMessageChannel, makeEventTarget, makeEvent, delay } from './events.mjs';
import { buildDomMocks } from './dom-mocks.mjs';

const MAIN_SRCS = MAIN_SCRIPTS.map(rel => ({ rel, src: readV3(rel) }));

export const runMainScripts = context => {
  for (const { rel, src } of MAIN_SRCS) {
    vm.runInContext(src, context, { filename: 'v3/' + rel });
  }
};

export function createMainEnv(options = {}) {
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

  const state = {
    perfObserverInstances: [],
    idleInstances: [],
    vfcQueue: new Map(),
    cancelledRealVfcs: [],
    realVfcSeq: 3000,
    wakeLockRequests: [],
    wakeLockSentinels: []
  };

  const mocks = buildDomMocks(options, realState, state);
  const winTarget = makeEventTarget();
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

  const { wakeLock, ...globalClasses } = mocks;
  const context = {
    ...globalClasses,
    Event: function(type, init = {}) { return makeEvent(type, init); },
    visualViewport,
    screen: screenObj,
    documentPictureInPicture: docPip,
    navigation: navObj,
    performance: Object.create(mocks.Performance.prototype),
    navigator: {
      scheduling: Object.create(mocks.Scheduling.prototype),
      wakeLock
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
      const ev = makeEvent('message', { source: vmWin, data, ports: transfer });
      winTarget.dispatchEvent(ev);
      return ev;
    }
  };
  context.window = context;
  context.self = context;
  context.top = context;

  vm.createContext(context);
  options.setupContext?.(context);
  runMainScripts(context);

  return {
    context,
    realState,
    winTarget,
    navObj,
    rafQueue,
    cancelledRealRafs,
    ...state
  };
}

/* completes the main.js handshake from the test side and delivers prefs */
export const setPrefs = async (context, prefs) => {
  const ch = new UnrefMessageChannel();
  context.postMessage({ __lwysCtv: true }, '*', [ch.port2]);
  ch.port1.postMessage({ type: 'prefs', prefs: { enabled: true, ...prefs } });
  await delay();
  return ch.port1;
};

/* captures what reaches the native EventTarget.prototype.addEventListener */
export const createCapturingEnv = (options = {}) => {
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

/* a Worker mock that really runs the worker source in its own vm context */
export const installMockWorker = (ctx, { throwOnCreate = false, errorAsync = false } = {}) => {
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
