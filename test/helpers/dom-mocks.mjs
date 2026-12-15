import { makeEventTarget, makeEvent } from './events.mjs';

export function buildDomMocks(options, realState, state) {
  const docTarget = makeEventTarget();

  class EventTarget {}
  EventTarget.prototype.addEventListener = options.onProtoAddEventListener || function() {};
  EventTarget.prototype.removeEventListener = function() {};

  class Window {}
  class Document {}
  const visGetter = () => (realState.hidden ? 'hidden' : 'visible');
  const hidGetter = () => realState.hidden;
  const fsGetter = () => realState.fullscreenElement;
  const fsBoolGetter = () => Boolean(realState.fullscreenElement);

  Object.defineProperties(Document.prototype, {
    visibilityState: { enumerable: true, configurable: true, get: visGetter },
    webkitVisibilityState: { enumerable: true, configurable: true, get: visGetter },
    mozVisibilityState: { enumerable: true, configurable: true, get: visGetter },
    msVisibilityState: { enumerable: true, configurable: true, get: visGetter },
    hidden: { enumerable: true, configurable: true, get: hidGetter },
    webkitHidden: { enumerable: true, configurable: true, get: hidGetter },
    mozHidden: { enumerable: true, configurable: true, get: hidGetter },
    msHidden: { enumerable: true, configurable: true, get: hidGetter },
    prerendering: { enumerable: true, configurable: true, get: () => true },
    wasDiscarded: { enumerable: true, configurable: true, get: () => true },
    activeElement: { enumerable: true, configurable: true, get: () => realState.activeElement },
    pointerLockElement: { enumerable: true, configurable: true, get: () => realState.pointerLockElement },
    webkitPointerLockElement: { enumerable: true, configurable: true, get: () => realState.pointerLockElement },
    mozPointerLockElement: { enumerable: true, configurable: true, get: () => realState.pointerLockElement },
    fullscreenElement: { enumerable: true, configurable: true, get: fsGetter },
    webkitFullscreenElement: { enumerable: true, configurable: true, get: fsGetter },
    mozFullScreenElement: { enumerable: true, configurable: true, get: fsGetter },
    msFullscreenElement: { enumerable: true, configurable: true, get: fsGetter },
    fullscreen: { enumerable: true, configurable: true, get: fsBoolGetter },
    webkitIsFullScreen: { enumerable: true, configurable: true, get: fsBoolGetter },
    mozFullScreen: { enumerable: true, configurable: true, get: fsBoolGetter },
    pictureInPictureElement: { enumerable: true, configurable: true, get: () => realState.pipElement }
  });
  Document.prototype.hasFocus = function() {
    return realState.hasFocus;
  };
  Document.prototype.exitFullscreen = function() {
    if (!realState.fullscreenElement) {
      return Promise.reject(new TypeError('Document not active'));
    }
    realState.fullscreenElement = null;
    return Promise.resolve();
  };

  class InputEvent {
    constructor(type, { inputType = '', dataTransfer = null, ...rest } = {}) {
      Object.assign(this, makeEvent(type, rest));
      this._inputType = inputType;
      this._dataTransfer = dataTransfer;
    }
  }
  Object.defineProperties(InputEvent.prototype, {
    inputType: {
      configurable: true,
      enumerable: true,
      get() {
        if (!(this instanceof InputEvent)) {
          throw new TypeError('Illegal invocation');
        }
        return this._inputType;
      }
    },
    dataTransfer: {
      configurable: true,
      enumerable: true,
      get() {
        if (!(this instanceof InputEvent)) {
          throw new TypeError('Illegal invocation');
        }
        return this._dataTransfer;
      }
    }
  });

  class Clipboard {}

  class Performance {}
  Performance.prototype.now = () => Date.now();
  Performance.prototype.getEntries = () => realState.perfEntries;
  Performance.prototype.getEntriesByType = type => realState.perfEntries.filter(e => e.entryType === type);
  Performance.prototype.getEntriesByName = (name, type) =>
    realState.perfEntries.filter(e => e.name === name && (!type || e.entryType === type));

  class PerformanceObserver {
    constructor(cb) {
      this._cb = cb;
      state.perfObserverInstances.push(this);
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

  class IdleDetector {
    constructor() {
      const et = makeEventTarget();
      this.addEventListener = et.addEventListener.bind(et);
      this.removeEventListener = et.removeEventListener.bind(et);
      this.dispatchEvent = et.dispatchEvent.bind(et);
      state.idleInstances.push(this);
    }
    static requestPermission() {
      return Promise.resolve('denied');
    }
  }
  Object.defineProperties(IdleDetector.prototype, {
    userState: { configurable: true, enumerable: true, get: () => realState.idleUserState },
    screenState: { configurable: true, enumerable: true, get: () => realState.idleScreenState }
  });

  class UserActivation {}
  Object.defineProperties(UserActivation.prototype, {
    isActive: { configurable: true, enumerable: true, get: () => realState.userActive },
    hasBeenActive: { configurable: true, enumerable: true, get: () => realState.userHasBeenActive }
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
    get: () => realState.audioState
  });

  class MediaSession {}
  Object.defineProperty(MediaSession.prototype, 'playbackState', {
    configurable: true,
    enumerable: true,
    get: () => realState.playbackState
  });

  class XRSession {}
  Object.defineProperty(XRSession.prototype, 'visibilityState', {
    configurable: true,
    enumerable: true,
    get: () => realState.xrVisState
  });

  class HTMLVideoElement {}
  HTMLVideoElement.prototype.requestVideoFrameCallback = cb => {
    const id = state.realVfcSeq++;
    state.vfcQueue.set(id, cb);
    return id;
  };
  HTMLVideoElement.prototype.cancelVideoFrameCallback = id => {
    state.cancelledRealVfcs.push(id);
    state.vfcQueue.delete(id);
  };

  class HTMLIFrameElement {}

  const document = Object.create(Document.prototype);
  document.documentElement = { tagName: 'HTML' };
  document.body = { tagName: 'BODY' };
  document.addEventListener = docTarget.addEventListener.bind(docTarget);
  document.removeEventListener = docTarget.removeEventListener.bind(docTarget);
  document.dispatchEvent = docTarget.dispatchEvent.bind(docTarget);
  document.querySelectorAll = () => [];

  const wakeLock = {
    request(type = 'screen') {
      state.wakeLockRequests.push(type);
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
      state.wakeLockSentinels.push(sentinel);
      return Promise.resolve(sentinel);
    }
  };

  return {
    Window, Document, EventTarget, InputEvent, Clipboard, Performance, PerformanceObserver,
    PerformanceNavigationTiming, IdleDetector, UserActivation, Scheduling,
    Keyboard, BaseAudioContext, MediaSession, XRSession, HTMLVideoElement,
    HTMLIFrameElement, document, wakeLock
  };
}
