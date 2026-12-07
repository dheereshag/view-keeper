/* global navigation */
{
  const INSTALLED = Symbol.for('__lwys_ctv_installed__');

  const alreadyInstalled = () => {
    try {
      const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
      return Boolean(desc && desc.get && desc.get[INSTALLED]);
    }
    catch (e) {
      return false;
    }
  };

  if (!alreadyInstalled()) {
    const prefs = {
      enabled: true,
      blur: true,
      focus: true,
      redirect: true,
      mouseleave: true,
      mouseout: true,
      visibility: true,
      pointercapture: true,
      fullscreen: false,
      aggressive: true,
      lifecycle: true,
      wakelock: true,
      pip: true
    };

    const isActive = (key = null) => prefs.enabled && (key === null || Boolean(prefs[key]));

    const block = e => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };

    const patchedRealms = new WeakSet();
    const prefsCallbacks = new Set();

    const onPrefsUpdate = () => {
      for (const cb of prefsCallbacks) {
        try {
          cb();
        }
        catch (e) {}
      }
    };

    /* One-time MessageChannel handshake with isolated.js */
    const onHandshake = e => {
      if (
        e.source !== window ||
        !e.data ||
        e.data.__lwysCtv !== true ||
        typeof e.data.nonce !== 'string' ||
        !e.ports ||
        !e.ports[0]
      ) {
        return;
      }
      block(e);
      window.removeEventListener('message', onHandshake, true);
      const port = e.ports[0];
      port.onmessage = msg => {
        if (msg.data && msg.data.type === 'prefs' && msg.data.prefs) {
          Object.assign(prefs, msg.data.prefs);
          onPrefsUpdate();
        }
      };
      port.start?.();
    };
    window.addEventListener('message', onHandshake, true);

    const patchRealm = win => {
      if (!win || patchedRealms.has(win)) {
        return;
      }
      let doc;
      let Doc;
      try {
        doc = win.document;
        Doc = win.Document;
        if (!doc || !Doc || !Doc.prototype) {
          return;
        }
      }
      catch (e) {
        return;
      }
      patchedRealms.add(win);

      const FnProto = win.Function.prototype;
      const origToString = FnProto.toString;
      const nativeStrings = new WeakMap();

      const registerNative = (fn, orig, fallbackName) => {
        if (typeof fn !== 'function') {
          return fn;
        }
        try {
          const str = typeof orig === 'function'
            ? origToString.call(orig)
            : `function ${fallbackName || fn.name || ''}() { [native code] }`;
          nativeStrings.set(fn, str);
        }
        catch (e) {}
        return fn;
      };

      const toStringProxy = new Proxy(origToString, {
        apply(target, thisArg, args) {
          if (isActive('aggressive') && nativeStrings.has(thisArg)) {
            return nativeStrings.get(thisArg);
          }
          return Reflect.apply(target, thisArg, args);
        }
      });
      nativeStrings.set(toStringProxy, origToString.call(origToString));
      try {
        Object.defineProperty(FnProto, 'toString', {
          configurable: true,
          writable: true,
          value: toStringProxy
        });
      }
      catch (e) {}

      const defineProtoGetter = (proto, prop, getter, fallbackName) => {
        if (!proto) {
          return null;
        }
        const origDesc = Object.getOwnPropertyDescriptor(proto, prop);
        registerNative(getter, origDesc && origDesc.get, `get ${fallbackName || prop}`);
        try {
          Object.defineProperty(proto, prop, {
            enumerable: true,
            configurable: true,
            get: getter
          });
        }
        catch (e) {}
        return origDesc;
      };

      const wrapProtoMethod = (proto, prop, handler) => {
        if (!proto || typeof proto[prop] !== 'function') {
          return null;
        }
        const orig = proto[prop];
        const proxy = new Proxy(orig, handler);
        registerNative(proxy, orig, prop);
        try {
          proto[prop] = proxy;
        }
        catch (e) {}
        return orig;
      };

      /* Save original descriptors before patching */
      const origVisState = Object.getOwnPropertyDescriptor(Doc.prototype, 'visibilityState');
      const origHidden = Object.getOwnPropertyDescriptor(Doc.prototype, 'hidden');
      const origHasFocus = Doc.prototype.hasFocus;
      const origActiveElement = Object.getOwnPropertyDescriptor(Doc.prototype, 'activeElement');

      const realHidden = () => {
        try {
          if (origHidden && origHidden.get) {
            return Boolean(origHidden.get.call(doc));
          }
          if (origVisState && origVisState.get) {
            return origVisState.get.call(doc) === 'hidden';
          }
        }
        catch (e) {}
        return false;
      };

      const realHasFocus = () => {
        try {
          return origHasFocus ? Boolean(origHasFocus.call(doc)) : true;
        }
        catch (e) {
          return true;
        }
      };

      /* Category A: Visibility, Prerendering & Performance */
      const visStateProps = ['visibilityState', 'webkitVisibilityState', 'mozVisibilityState', 'msVisibilityState'];
      for (const prop of visStateProps) {
        const origDesc = Object.getOwnPropertyDescriptor(Doc.prototype, prop);
        const getter = function() {
          if (!(this instanceof Doc)) {
            throw new TypeError('Illegal invocation');
          }
          if (isActive('visibility')) {
            return 'visible';
          }
          if (origDesc && origDesc.get) {
            return origDesc.get.call(this);
          }
          return realHidden() ? 'hidden' : 'visible';
        };
        if (prop === 'visibilityState') {
          getter[INSTALLED] = true;
        }
        defineProtoGetter(Doc.prototype, prop, getter, prop);
      }

      const hiddenProps = ['hidden', 'webkitHidden', 'mozHidden', 'msHidden'];
      for (const prop of hiddenProps) {
        const origDesc = Object.getOwnPropertyDescriptor(Doc.prototype, prop);
        const getter = function() {
          if (!(this instanceof Doc)) {
            throw new TypeError('Illegal invocation');
          }
          if (isActive('visibility')) {
            return false;
          }
          if (origDesc && origDesc.get) {
            return origDesc.get.call(this);
          }
          return realHidden();
        };
        defineProtoGetter(Doc.prototype, prop, getter, prop);
      }

      for (const prop of ['prerendering', 'wasDiscarded']) {
        const origDesc = Object.getOwnPropertyDescriptor(Doc.prototype, prop);
        const getter = function() {
          if (!(this instanceof Doc)) {
            throw new TypeError('Illegal invocation');
          }
          if (isActive('visibility')) {
            return false;
          }
          if (origDesc && origDesc.get) {
            return origDesc.get.call(this);
          }
          return false;
        };
        defineProtoGetter(Doc.prototype, prop, getter, prop);
      }

      /* WakeLock re-request hook runs before visibilitychange blocker */
      const wakeLockSentinels = new Set();
      let origWakeLockRequest = null;

      win.addEventListener('visibilitychange', e => {
        if (!realHidden() && isActive('wakelock') && origWakeLockRequest && win.navigator?.wakeLock) {
          for (const item of wakeLockSentinels) {
            if (item.released) {
              origWakeLockRequest.call(win.navigator.wakeLock, item.type).then(sentinel => {
                item.sentinel = sentinel;
                item.released = false;
              }).catch(() => {});
            }
          }
        }
        if (isActive('visibility')) {
          block(e);
        }
      }, true);

      for (const ev of ['webkitvisibilitychange', 'mozvisibilitychange', 'msvisibilitychange', 'prerenderingchange']) {
        win.addEventListener(ev, e => {
          if (isActive('visibility')) {
            block(e);
          }
        }, true);
      }

      const rewritePerfEntry = entry => {
        if (entry && entry.entryType === 'visibility-state' && entry.name !== 'visible') {
          return new Proxy(entry, {
            get(target, prop) {
              if (prop === 'name') {
                return 'visible';
              }
              const val = Reflect.get(target, prop, target);
              return typeof val === 'function' ? val.bind(target) : val;
            }
          });
        }
        return entry;
      };

      const filterPerfEntries = (entries, name, type) => {
        if (!Array.isArray(entries)) {
          return entries;
        }
        if (type === 'visibility-state' && name === 'hidden') {
          return [];
        }
        return entries.map(rewritePerfEntry);
      };

      if (win.Performance && win.Performance.prototype) {
        wrapProtoMethod(win.Performance.prototype, 'getEntries', {
          apply(target, self, args) {
            const res = Reflect.apply(target, self, args);
            return isActive('aggressive') ? filterPerfEntries(res) : res;
          }
        });
        wrapProtoMethod(win.Performance.prototype, 'getEntriesByType', {
          apply(target, self, args) {
            const res = Reflect.apply(target, self, args);
            return isActive('aggressive') ? filterPerfEntries(res, null, args[0]) : res;
          }
        });
        wrapProtoMethod(win.Performance.prototype, 'getEntriesByName', {
          apply(target, self, args) {
            const res = Reflect.apply(target, self, args);
            return isActive('aggressive') ? filterPerfEntries(res, args[0], args[1]) : res;
          }
        });
      }
      else if (win.performance) {
        wrapProtoMethod(win.performance, 'getEntries', {
          apply(target, self, args) {
            const res = Reflect.apply(target, self, args);
            return isActive('aggressive') ? filterPerfEntries(res) : res;
          }
        });
        wrapProtoMethod(win.performance, 'getEntriesByType', {
          apply(target, self, args) {
            const res = Reflect.apply(target, self, args);
            return isActive('aggressive') ? filterPerfEntries(res, null, args[0]) : res;
          }
        });
        wrapProtoMethod(win.performance, 'getEntriesByName', {
          apply(target, self, args) {
            const res = Reflect.apply(target, self, args);
            return isActive('aggressive') ? filterPerfEntries(res, args[0], args[1]) : res;
          }
        });
      }

      if (typeof win.PerformanceObserver === 'function') {
        const OrigPerfObserver = win.PerformanceObserver;
        const PerfObserverProxy = new Proxy(OrigPerfObserver, {
          construct(target, args, newTarget) {
            const [cb, ...rest] = args;
            const wrappedCb = typeof cb === 'function'
              ? function(list, observer) {
                if (!isActive('aggressive')) {
                  return cb.call(this, list, observer);
                }
                const listProxy = new Proxy(list, {
                  get(t, prop) {
                    const val = Reflect.get(t, prop, t);
                    if (prop === 'getEntries') {
                      return () => filterPerfEntries(t.getEntries());
                    }
                    if (prop === 'getEntriesByType') {
                      return type => filterPerfEntries(t.getEntriesByType(type), null, type);
                    }
                    if (prop === 'getEntriesByName') {
                      return (name, type) => filterPerfEntries(t.getEntriesByName(name, type), name, type);
                    }
                    return typeof val === 'function' ? val.bind(t) : val;
                  }
                });
                return cb.call(this, listProxy, observer);
              }
              : cb;
            return Reflect.construct(target, [wrappedCb, ...rest], newTarget);
          }
        });
        registerNative(PerfObserverProxy, OrigPerfObserver, 'PerformanceObserver');
        win.PerformanceObserver = PerfObserverProxy;
      }

      if (win.PerformanceNavigationTiming && win.PerformanceNavigationTiming.prototype) {
        const origActivationStart = Object.getOwnPropertyDescriptor(
          win.PerformanceNavigationTiming.prototype,
          'activationStart'
        );
        if (origActivationStart) {
          defineProtoGetter(win.PerformanceNavigationTiming.prototype, 'activationStart', function() {
            if (isActive('aggressive')) {
              return 0;
            }
            return origActivationStart.get ? origActivationStart.get.call(this) : 0;
          }, 'activationStart');
        }
      }

      /* Category B: Focus & Blur */
      wrapProtoMethod(Doc.prototype, 'hasFocus', {
        apply(target, self, args) {
          if (!(self instanceof Doc)) {
            throw new TypeError('Illegal invocation');
          }
          if (isActive('focus')) {
            return true;
          }
          return Reflect.apply(target, self, args);
        }
      });

      const isDocOrWinTarget = target =>
        target === win ||
        target === doc ||
        target === doc.documentElement ||
        target === doc.body;

      win.addEventListener('focus', e => {
        if (isActive('focus') && isDocOrWinTarget(e.target)) {
          block(e);
        }
      }, true);

      win.addEventListener('blur', e => {
        if (isActive('blur') && isDocOrWinTarget(e.target)) {
          block(e);
        }
      }, true);

      win.addEventListener('focusin', e => {
        if (isActive('focus') && (e.target === win || e.target === doc || (e.relatedTarget === null && !realHasFocus()))) {
          block(e);
        }
      }, true);

      win.addEventListener('focusout', e => {
        if (isActive('blur') && (e.target === win || e.target === doc || (e.relatedTarget === null && !realHasFocus()))) {
          block(e);
        }
      }, true);

      if (origActiveElement) {
        defineProtoGetter(Doc.prototype, 'activeElement', function() {
          if (!(this instanceof Doc)) {
            throw new TypeError('Illegal invocation');
          }
          const real = origActiveElement.get ? origActiveElement.get.call(this) : null;
          if (isActive('focus') && !real && (!realHasFocus() || realHidden())) {
            return this.body || this.documentElement || null;
          }
          return real;
        }, 'activeElement');
      }

      const wrapOnEventSetter = (proto, prop, prefKey, shouldSuppress) => {
        if (!proto) {
          return;
        }
        const origDesc = Object.getOwnPropertyDescriptor(proto, prop);
        if (!origDesc || !origDesc.configurable) {
          return;
        }
        const handlerMap = new WeakMap();
        const getter = function() {
          const val = origDesc.get ? origDesc.get.call(this) : null;
          return (val && handlerMap.get(val)) || val;
        };
        const setter = function(fn) {
          if (typeof fn !== 'function') {
            return origDesc.set ? origDesc.set.call(this, fn) : undefined;
          }
          const wrapped = function(e) {
            if (isActive(prefKey) && shouldSuppress(e)) {
              return;
            }
            return fn.call(this, e);
          };
          handlerMap.set(wrapped, fn);
          return origDesc.set ? origDesc.set.call(this, wrapped) : undefined;
        };
        registerNative(getter, origDesc.get, `get ${prop}`);
        registerNative(setter, origDesc.set, `set ${prop}`);
        try {
          Object.defineProperty(proto, prop, {
            enumerable: origDesc.enumerable,
            configurable: true,
            get: getter,
            set: setter
          });
        }
        catch (e) {}
      };

      const focusSuppress = e => e && (e.target === win || e.target === doc || (e.relatedTarget === null && !realHasFocus()));
      for (const proto of [win.Window?.prototype, win, Doc.prototype]) {
        wrapOnEventSetter(proto, 'onblur', 'blur', focusSuppress);
        wrapOnEventSetter(proto, 'onfocus', 'focus', focusSuppress);
        wrapOnEventSetter(proto, 'onfocusin', 'focus', focusSuppress);
        wrapOnEventSetter(proto, 'onfocusout', 'blur', focusSuppress);
      }

      /* Category C: Mouse, Pointer & Pointer Lock */
      for (const ev of ['mouseleave', 'pointerleave', 'mouseenter', 'pointerenter']) {
        win.addEventListener(ev, e => {
          if (isActive('mouseleave') && (isDocOrWinTarget(e.target) || e.relatedTarget === null)) {
            block(e);
          }
        }, true);
      }

      for (const ev of ['mouseout', 'pointerout']) {
        win.addEventListener(ev, e => {
          if (
            isActive('mouseout') &&
            (e.relatedTarget === null || e.target === doc || e.target === doc.documentElement || e.target === doc.body)
          ) {
            block(e);
          }
        }, true);
      }

      win.addEventListener('lostpointercapture', e => {
        if (isActive('pointercapture') && (!realHasFocus() || realHidden())) {
          block(e);
        }
      }, true);

      let lastPointerLockElement = null;
      const origPointerLockEl = Object.getOwnPropertyDescriptor(Doc.prototype, 'pointerLockElement') ||
        Object.getOwnPropertyDescriptor(Doc.prototype, 'webkitPointerLockElement') ||
        Object.getOwnPropertyDescriptor(Doc.prototype, 'mozPointerLockElement');

      const realPointerLockElement = () => {
        try {
          return origPointerLockEl && origPointerLockEl.get ? origPointerLockEl.get.call(doc) : null;
        }
        catch (e) {
          return null;
        }
      };

      for (const prop of ['pointerLockElement', 'webkitPointerLockElement', 'mozPointerLockElement']) {
        const origDesc = Object.getOwnPropertyDescriptor(Doc.prototype, prop);
        if (origDesc || prop === 'pointerLockElement') {
          defineProtoGetter(Doc.prototype, prop, function() {
            if (!(this instanceof Doc)) {
              throw new TypeError('Illegal invocation');
            }
            if (isActive('pointercapture') && realHidden()) {
              return lastPointerLockElement;
            }
            return origDesc && origDesc.get ? origDesc.get.call(this) : realPointerLockElement();
          }, prop);
        }
      }

      win.addEventListener('pointerlockchange', e => {
        if (!realHidden()) {
          lastPointerLockElement = realPointerLockElement();
        }
        else if (isActive('pointercapture')) {
          block(e);
        }
      }, true);

      win.addEventListener('pointerlockerror', e => {
        if (isActive('pointercapture') && realHidden()) {
          block(e);
        }
      }, true);

      /* Category D: Lifecycle & Navigation Redirects */
      for (const ev of ['freeze', 'resume', 'pagehide']) {
        win.addEventListener(ev, e => {
          if (isActive('lifecycle')) {
            block(e);
          }
        }, true);
      }
      win.addEventListener('pageshow', e => {
        if (isActive('lifecycle') && e.persisted === true) {
          block(e);
        }
      }, true);

      const neutralizeMetaRefresh = () => {
        if (!isActive('redirect') || !realHidden() || !doc.querySelectorAll) {
          return;
        }
        try {
          const metas = doc.querySelectorAll('meta[http-equiv="refresh" i]');
          for (const meta of metas) {
            if (meta.hasAttribute('content')) {
              meta.setAttribute('data-lwys-content', meta.getAttribute('content'));
              meta.removeAttribute('content');
            }
          }
        }
        catch (e) {}
      };

      if (win === win.top && typeof win.navigation !== 'undefined') {
        let redirectHref = null;
        const onBeforeUnload = e => {
          if (redirectHref && isActive('redirect') && realHidden()) {
            e.preventDefault();
            e.returnValue = 'no';
          }
        };
        win.navigation.addEventListener('navigate', e => {
          if (
            isActive('redirect') &&
            realHidden() &&
            (e.navigationType === 'reload' || e.navigationType === 'push' || e.navigationType === 'replace')
          ) {
            if (e.cancelable) {
              e.preventDefault();
            }
            else {
              redirectHref = e.destination ? e.destination.url : 'blocked';
              win.addEventListener('beforeunload', onBeforeUnload);
            }
          }
        });
        win.addEventListener('visibilitychange', () => {
          if (!realHidden()) {
            redirectHref = null;
            win.removeEventListener('beforeunload', onBeforeUnload);
          }
          else {
            neutralizeMetaRefresh();
          }
        }, true);
      }

      if (typeof win.MutationObserver === 'function') {
        try {
          const mo = new win.MutationObserver(() => {
            if (isActive('redirect') && realHidden()) {
              neutralizeMetaRefresh();
            }
          });
          mo.observe(doc.documentElement || doc, { childList: true, subtree: true });
        }
        catch (e) {}
      }

      /* Category E: IdleDetector, UserActivation & Scheduling */
      if (typeof win.IdleDetector === 'function' && win.IdleDetector.prototype) {
        const IdleProto = win.IdleDetector.prototype;
        const origUserState = Object.getOwnPropertyDescriptor(IdleProto, 'userState');
        const origScreenState = Object.getOwnPropertyDescriptor(IdleProto, 'screenState');

        defineProtoGetter(IdleProto, 'userState', function() {
          if (isActive()) {
            return 'active';
          }
          return origUserState && origUserState.get ? origUserState.get.call(this) : 'active';
        }, 'userState');

        defineProtoGetter(IdleProto, 'screenState', function() {
          if (isActive()) {
            return 'unlocked';
          }
          return origScreenState && origScreenState.get ? origScreenState.get.call(this) : 'unlocked';
        }, 'screenState');

        if (typeof win.IdleDetector.requestPermission === 'function') {
          const origReqPerm = win.IdleDetector.requestPermission;
          const permProxy = new Proxy(origReqPerm, {
            apply(target, self, args) {
              if (isActive()) {
                return Promise.resolve('granted');
              }
              return Reflect.apply(target, self, args);
            }
          });
          registerNative(permProxy, origReqPerm, 'requestPermission');
          win.IdleDetector.requestPermission = permProxy;
        }

        const OrigIdleDetector = win.IdleDetector;
        const IdleProxy = new Proxy(OrigIdleDetector, {
          construct(target, args, newTarget) {
            const instance = Reflect.construct(target, args, newTarget);
            instance.addEventListener('change', e => {
              if (isActive() && realHidden()) {
                block(e);
              }
            }, true);
            return instance;
          }
        });
        registerNative(IdleProxy, OrigIdleDetector, 'IdleDetector');
        win.IdleDetector = IdleProxy;
      }

      if (win.UserActivation && win.UserActivation.prototype) {
        for (const prop of ['isActive', 'hasBeenActive']) {
          const origDesc = Object.getOwnPropertyDescriptor(win.UserActivation.prototype, prop);
          if (origDesc) {
            defineProtoGetter(win.UserActivation.prototype, prop, function() {
              if (isActive()) {
                return true;
              }
              return origDesc.get ? origDesc.get.call(this) : false;
            }, prop);
          }
        }
      }

      const schedulingTarget = (win.Scheduling && win.Scheduling.prototype)
        ? win.Scheduling.prototype
        : win.navigator?.scheduling;
      if (schedulingTarget && typeof schedulingTarget.isInputPending === 'function') {
        wrapProtoMethod(schedulingTarget, 'isInputPending', {
          apply(target, self, args) {
            if (isActive() && realHidden()) {
              return false;
            }
            return Reflect.apply(target, self, args);
          }
        });
      }

      /* Category F: Fullscreen */
      {
        const origFsEl = Object.getOwnPropertyDescriptor(Doc.prototype, 'fullscreenElement') ||
          Object.getOwnPropertyDescriptor(Doc.prototype, 'webkitFullscreenElement') ||
          Object.getOwnPropertyDescriptor(Doc.prototype, 'mozFullScreenElement') ||
          Object.getOwnPropertyDescriptor(Doc.prototype, 'msFullscreenElement');

        let recordedFsElement = null;
        const readRealFsElement = () => {
          try {
            return origFsEl && origFsEl.get ? origFsEl.get.call(doc) : null;
          }
          catch (e) {
            return null;
          }
        };

        const isFullscreenSpoofed = () => isActive('fullscreen') && realHidden();
        const isFullscreenActiveSpoof = () => isFullscreenSpoofed() && Boolean(recordedFsElement);

        const fsElGetter = function() {
          if (!(this instanceof Doc)) {
            throw new TypeError('Illegal invocation');
          }
          return isFullscreenSpoofed() ? recordedFsElement : readRealFsElement();
        };
        const fsBoolGetter = function() {
          if (!(this instanceof Doc)) {
            throw new TypeError('Illegal invocation');
          }
          return Boolean(isFullscreenSpoofed() ? recordedFsElement : readRealFsElement());
        };

        const fsElProps = ['fullscreenElement', 'webkitFullscreenElement', 'mozFullScreenElement', 'msFullscreenElement'];
        const fsBoolProps = ['fullscreen', 'webkitIsFullScreen', 'mozFullScreen'];

        const onFsChange = e => {
          recordedFsElement = readRealFsElement();
          if (isFullscreenSpoofed()) {
            block(e);
          }
        };
        const onFsError = e => {
          if (isFullscreenSpoofed()) {
            block(e);
          }
        };

        const fsEvents = ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'msfullscreenchange'];
        const fsErrorEvents = ['fullscreenerror', 'webkitfullscreenerror', 'mozfullscreenerror', 'msfullscreenerror'];

        let fsInstalled = false;
        const savedFsDescriptors = new Map();

        const installFullscreen = () => {
          if (fsInstalled) {
            return;
          }
          fsInstalled = true;
          recordedFsElement = readRealFsElement();
          for (const prop of fsElProps) {
            savedFsDescriptors.set(prop, Object.getOwnPropertyDescriptor(Doc.prototype, prop));
            defineProtoGetter(Doc.prototype, prop, fsElGetter, prop);
          }
          for (const prop of fsBoolProps) {
            savedFsDescriptors.set(prop, Object.getOwnPropertyDescriptor(Doc.prototype, prop));
            defineProtoGetter(Doc.prototype, prop, fsBoolGetter, prop);
          }
          for (const ev of fsEvents) {
            win.addEventListener(ev, onFsChange, true);
          }
          for (const ev of fsErrorEvents) {
            win.addEventListener(ev, onFsError, true);
          }
        };

        const uninstallFullscreen = () => {
          if (!fsInstalled) {
            return;
          }
          fsInstalled = false;
          for (const ev of fsEvents) {
            win.removeEventListener(ev, onFsChange, true);
          }
          for (const ev of fsErrorEvents) {
            win.removeEventListener(ev, onFsError, true);
          }
          for (const [prop, desc] of savedFsDescriptors) {
            if (desc) {
              Object.defineProperty(Doc.prototype, prop, desc);
            }
          }
          savedFsDescriptors.clear();
          recordedFsElement = null;
        };

        const syncFullscreen = () => {
          if (isActive('fullscreen')) {
            installFullscreen();
          }
          else {
            uninstallFullscreen();
          }
        };
        syncFullscreen();
        prefsCallbacks.add(syncFullscreen);

        if (typeof win.matchMedia === 'function') {
          const origMatchMedia = win.matchMedia;
          const matchMediaProxy = new Proxy(origMatchMedia, {
            apply(target, self, args) {
              const mql = Reflect.apply(target, self, args);
              if (
                isFullscreenActiveSpoof() &&
                typeof args[0] === 'string' &&
                /\(\s*display-mode\s*:\s*fullscreen\s*\)/i.test(args[0]) &&
                mql
              ) {
                return new Proxy(mql, {
                  get(t, prop) {
                    if (prop === 'matches') {
                      return true;
                    }
                    const val = Reflect.get(t, prop, t);
                    return typeof val === 'function' ? val.bind(t) : val;
                  }
                });
              }
              return mql;
            }
          });
          registerNative(matchMediaProxy, origMatchMedia, 'matchMedia');
          win.matchMedia = matchMediaProxy;
        }

        win.addEventListener('resize', e => {
          if (isFullscreenSpoofed()) {
            block(e);
          }
        }, true);
        if (win.visualViewport && typeof win.visualViewport.addEventListener === 'function') {
          win.visualViewport.addEventListener('resize', e => {
            if (isFullscreenSpoofed()) {
              block(e);
            }
          }, true);
        }

        for (const ev of ['screenschange', 'currentscreenchange']) {
          win.addEventListener(ev, e => {
            if (isFullscreenSpoofed()) {
              block(e);
            }
          }, true);
        }
        if (win.screen && typeof win.screen.addEventListener === 'function') {
          for (const ev of ['change', 'screenschange', 'currentscreenchange']) {
            win.screen.addEventListener(ev, e => {
              if (isFullscreenSpoofed()) {
                block(e);
              }
            }, true);
          }
        }

        if (win.Keyboard && win.Keyboard.prototype) {
          wrapProtoMethod(win.Keyboard.prototype, 'lock', {
            apply(target, self, args) {
              if (isFullscreenActiveSpoof()) {
                return Promise.resolve();
              }
              return Reflect.apply(target, self, args);
            }
          });
          wrapProtoMethod(win.Keyboard.prototype, 'unlock', {
            apply(target, self, args) {
              if (isFullscreenActiveSpoof()) {
                return undefined;
              }
              return Reflect.apply(target, self, args);
            }
          });
        }
      }

      /* Category G: PiP, WakeLock, AudioContext, MediaSession, XRSession */
      {
        const origPipEl = Object.getOwnPropertyDescriptor(Doc.prototype, 'pictureInPictureElement');
        let lastPipElement = null;
        const readRealPip = () => {
          try {
            return origPipEl && origPipEl.get ? origPipEl.get.call(doc) : null;
          }
          catch (e) {
            return null;
          }
        };

        if (origPipEl) {
          defineProtoGetter(Doc.prototype, 'pictureInPictureElement', function() {
            if (!(this instanceof Doc)) {
              throw new TypeError('Illegal invocation');
            }
            if (isActive('pip') && realHidden()) {
              return lastPipElement;
            }
            return readRealPip();
          }, 'pictureInPictureElement');
        }

        for (const ev of ['enterpictureinpicture', 'leavepictureinpicture', 'webkitpresentationmodechanged']) {
          win.addEventListener(ev, e => {
            if (!realHidden()) {
              lastPipElement = readRealPip();
            }
            else if (isActive('pip')) {
              block(e);
            }
          }, true);
        }

        if (win.documentPictureInPicture && typeof win.documentPictureInPicture.addEventListener === 'function') {
          win.documentPictureInPicture.addEventListener('enter', e => {
            if (isActive('pip') && realHidden()) {
              block(e);
            }
          }, true);
        }
      }

      const wakeLockTarget = (win.WakeLock && win.WakeLock.prototype)
        ? win.WakeLock.prototype
        : win.navigator?.wakeLock;
      if (wakeLockTarget && typeof wakeLockTarget.request === 'function') {
        const origReq = wakeLockTarget.request;
        origWakeLockRequest = origReq;
        wrapProtoMethod(wakeLockTarget, 'request', {
          apply(target, self, args) {
            const type = args[0] || 'screen';
            return Reflect.apply(target, self, args).then(sentinel => {
              const record = { type, sentinel, released: false };
              wakeLockSentinels.add(record);
              if (sentinel && typeof sentinel.addEventListener === 'function') {
                sentinel.addEventListener('release', e => {
                  record.released = true;
                  if (isActive('wakelock') && realHidden()) {
                    block(e);
                  }
                }, true);
              }
              return new Proxy(sentinel, {
                get(t, prop) {
                  if (prop === 'released' && isActive('wakelock') && realHidden()) {
                    return false;
                  }
                  const val = Reflect.get(t, prop, t);
                  return typeof val === 'function' ? val.bind(t) : val;
                }
              });
            });
          }
        });
      }

      if (win.BaseAudioContext && win.BaseAudioContext.prototype) {
        const origState = Object.getOwnPropertyDescriptor(win.BaseAudioContext.prototype, 'state');
        if (origState) {
          defineProtoGetter(win.BaseAudioContext.prototype, 'state', function() {
            if (isActive('aggressive') && realHidden()) {
              return 'running';
            }
            return origState.get ? origState.get.call(this) : 'running';
          }, 'state');
        }
        win.addEventListener('statechange', e => {
          if (isActive('aggressive') && realHidden() && e.target instanceof win.BaseAudioContext) {
            block(e);
          }
        }, true);
      }

      if (win.MediaSession && win.MediaSession.prototype) {
        const origPlayback = Object.getOwnPropertyDescriptor(win.MediaSession.prototype, 'playbackState');
        if (origPlayback) {
          defineProtoGetter(win.MediaSession.prototype, 'playbackState', function() {
            if (isActive('aggressive') && realHidden()) {
              return 'playing';
            }
            return origPlayback.get ? origPlayback.get.call(this) : 'none';
          }, 'playbackState');
        }
      }

      if (win.XRSession && win.XRSession.prototype) {
        const origXrVis = Object.getOwnPropertyDescriptor(win.XRSession.prototype, 'visibilityState');
        if (origXrVis) {
          defineProtoGetter(win.XRSession.prototype, 'visibilityState', function() {
            if (isActive('aggressive') && realHidden()) {
              return 'visible';
            }
            return origXrVis.get ? origXrVis.get.call(this) : 'visible';
          }, 'visibilityState');
        }
      }

      /* Category H: rAF, IdleCallback, VideoFrameCallback & IntersectionObserver */
      {
        const rafMap = new Map();
        let nextRafId = 1;
        let lastRafTime = 0;

        const origRAF = win.requestAnimationFrame;
        const origCancelRAF = win.cancelAnimationFrame;

        if (typeof origRAF === 'function' && typeof origCancelRAF === 'function') {
          const rafProxy = new Proxy(origRAF, {
            apply(target, self, args) {
              const cb = args[0];
              if (typeof cb !== 'function') {
                return Reflect.apply(target, self, args);
              }
              const id = nextRafId++;
              if (isActive() && realHidden()) {
                const now = Date.now();
                const delay = Math.max(0, 16 - (now - lastRafTime));
                lastRafTime = now + delay;
                const timerId = win.setTimeout(() => {
                  if (!rafMap.has(id)) {
                    return;
                  }
                  rafMap.delete(id);
                  cb(win.performance ? win.performance.now() : Date.now());
                }, delay);
                rafMap.set(id, { type: 'timer', realId: timerId });
              }
              else {
                const realId = Reflect.apply(target, self, [ts => {
                  if (!rafMap.has(id)) {
                    return;
                  }
                  rafMap.delete(id);
                  cb(ts);
                }]);
                rafMap.set(id, { type: 'raf', realId });
              }
              return id;
            }
          });
          const cancelRafProxy = new Proxy(origCancelRAF, {
            apply(target, self, args) {
              const id = args[0];
              const entry = rafMap.get(id);
              if (entry) {
                rafMap.delete(id);
                if (entry.type === 'timer') {
                  win.clearTimeout(entry.realId);
                  return undefined;
                }
                return Reflect.apply(target, self, [entry.realId]);
              }
              return Reflect.apply(target, self, args);
            }
          });
          registerNative(rafProxy, origRAF, 'requestAnimationFrame');
          registerNative(cancelRafProxy, origCancelRAF, 'cancelAnimationFrame');
          win.requestAnimationFrame = rafProxy;
          win.cancelAnimationFrame = cancelRafProxy;
        }
      }

      if (typeof win.requestIdleCallback === 'function' && typeof win.cancelIdleCallback === 'function') {
        const idleMap = new Map();
        let nextIdleId = 1;
        const origIdle = win.requestIdleCallback;
        const origCancelIdle = win.cancelIdleCallback;

        const idleProxy = new Proxy(origIdle, {
          apply(target, self, args) {
            const cb = args[0];
            if (typeof cb !== 'function') {
              return Reflect.apply(target, self, args);
            }
            const id = nextIdleId++;
            if (isActive() && realHidden()) {
              const timerId = win.setTimeout(() => {
                if (!idleMap.has(id)) {
                  return;
                }
                idleMap.delete(id);
                cb({ didTimeout: false, timeRemaining: () => 50 });
              }, 16);
              idleMap.set(id, { type: 'timer', realId: timerId });
            }
            else {
              const realId = Reflect.apply(target, self, [deadline => {
                if (!idleMap.has(id)) {
                  return;
                }
                idleMap.delete(id);
                cb(deadline);
              }, args[1]]);
              idleMap.set(id, { type: 'idle', realId });
            }
            return id;
          }
        });
        const cancelIdleProxy = new Proxy(origCancelIdle, {
          apply(target, self, args) {
            const id = args[0];
            const entry = idleMap.get(id);
            if (entry) {
              idleMap.delete(id);
              if (entry.type === 'timer') {
                win.clearTimeout(entry.realId);
                return undefined;
              }
              return Reflect.apply(target, self, [entry.realId]);
            }
            return Reflect.apply(target, self, args);
          }
        });
        registerNative(idleProxy, origIdle, 'requestIdleCallback');
        registerNative(cancelIdleProxy, origCancelIdle, 'cancelIdleCallback');
        win.requestIdleCallback = idleProxy;
        win.cancelIdleCallback = cancelIdleProxy;
      }

      if (
        win.HTMLVideoElement &&
        win.HTMLVideoElement.prototype &&
        typeof win.HTMLVideoElement.prototype.requestVideoFrameCallback === 'function'
      ) {
        const vfcMap = new Map();
        let nextVfcId = 1;
        const origVfc = win.HTMLVideoElement.prototype.requestVideoFrameCallback;
        const origCancelVfc = win.HTMLVideoElement.prototype.cancelVideoFrameCallback;

        wrapProtoMethod(win.HTMLVideoElement.prototype, 'requestVideoFrameCallback', {
          apply(target, self, args) {
            const cb = args[0];
            if (typeof cb !== 'function') {
              return Reflect.apply(target, self, args);
            }
            const id = nextVfcId++;
            if (isActive() && realHidden()) {
              const timerId = win.setTimeout(() => {
                if (!vfcMap.has(id)) {
                  return;
                }
                vfcMap.delete(id);
                const now = win.performance ? win.performance.now() : Date.now();
                cb(now, {
                  presentationTime: now,
                  expectedDisplayTime: now + 16.6,
                  width: self.videoWidth || 0,
                  height: self.videoHeight || 0,
                  mediaTime: self.currentTime || 0,
                  presentedFrames: 0
                });
              }, 16);
              vfcMap.set(id, { type: 'timer', realId: timerId });
            }
            else {
              const realId = origVfc.call(self, (now, meta) => {
                if (!vfcMap.has(id)) {
                  return;
                }
                vfcMap.delete(id);
                cb(now, meta);
              });
              vfcMap.set(id, { type: 'vfc', realId });
            }
            return id;
          }
        });

        if (typeof origCancelVfc === 'function') {
          wrapProtoMethod(win.HTMLVideoElement.prototype, 'cancelVideoFrameCallback', {
            apply(target, self, args) {
              const id = args[0];
              const entry = vfcMap.get(id);
              if (entry) {
                vfcMap.delete(id);
                if (entry.type === 'timer') {
                  win.clearTimeout(entry.realId);
                  return undefined;
                }
                return origCancelVfc.call(self, entry.realId);
              }
              return Reflect.apply(target, self, args);
            }
          });
        }
      }

      if (typeof win.IntersectionObserver === 'function') {
        const OrigIO = win.IntersectionObserver;
        const IOProxy = new Proxy(OrigIO, {
          construct(target, args, newTarget) {
            const [cb, ...rest] = args;
            const wrappedCb = typeof cb === 'function'
              ? function(entries, observer) {
                if (!isActive('aggressive') || !realHidden() || !Array.isArray(entries)) {
                  return cb.call(this, entries, observer);
                }
                const proxiedEntries = entries.map(entry => new Proxy(entry, {
                  get(t, prop) {
                    if (prop === 'isVisible') {
                      return true;
                    }
                    const val = Reflect.get(t, prop, t);
                    return typeof val === 'function' ? val.bind(t) : val;
                  }
                }));
                return cb.call(this, proxiedEntries, observer);
              }
              : cb;
            return Reflect.construct(target, [wrappedCb, ...rest], newTarget);
          }
        });
        registerNative(IOProxy, OrigIO, 'IntersectionObserver');
        win.IntersectionObserver = IOProxy;
      }

      /* Category I: EventTarget.prototype.addEventListener & Child Realms */
      if (win.EventTarget && win.EventTarget.prototype) {
        const listenerWrappers = new WeakMap();
        const SUPPRESSED_EVENTS = {
          visibilitychange: () => isActive('visibility'),
          webkitvisibilitychange: () => isActive('visibility'),
          mozvisibilitychange: () => isActive('visibility'),
          msvisibilitychange: () => isActive('visibility'),
          prerenderingchange: () => isActive('visibility'),
          freeze: () => isActive('lifecycle'),
          resume: () => isActive('lifecycle'),
          pagehide: () => isActive('lifecycle')
        };

        wrapProtoMethod(win.EventTarget.prototype, 'addEventListener', {
          apply(target, self, args) {
            const [type, listener, options] = args;
            if (type === 'unload' && (self === win || self === doc)) {
              try {
                const policy = doc.permissionsPolicy || doc.featurePolicy;
                if (policy && typeof policy.allowsFeature === 'function' && policy.allowsFeature('unload') === false) {
                  return;
                }
              }
              catch (e) {}
            }
            const check = SUPPRESSED_EVENTS[type];
            if (check && (self === win || self === doc) && typeof listener === 'function') {
              let perTarget = listenerWrappers.get(listener);
              if (!perTarget) {
                perTarget = function(e) {
                  if (check()) {
                    return;
                  }
                  return listener.call(this, e);
                };
                listenerWrappers.set(listener, perTarget);
              }
              return Reflect.apply(target, self, [type, perTarget, options]);
            }
            return Reflect.apply(target, self, args);
          }
        });

        wrapProtoMethod(win.EventTarget.prototype, 'removeEventListener', {
          apply(target, self, args) {
            const [type, listener, options] = args;
            if (SUPPRESSED_EVENTS[type] && (self === win || self === doc) && typeof listener === 'function') {
              const wrapped = listenerWrappers.get(listener);
              if (wrapped) {
                return Reflect.apply(target, self, [type, wrapped, options]);
              }
            }
            return Reflect.apply(target, self, args);
          }
        });
      }

      /* Patch same-origin child realms (about:blank iframes & window.open) */
      if (win.HTMLIFrameElement && win.HTMLIFrameElement.prototype) {
        const iframeProto = win.HTMLIFrameElement.prototype;
        const origCW = Object.getOwnPropertyDescriptor(iframeProto, 'contentWindow');
        const origCD = Object.getOwnPropertyDescriptor(iframeProto, 'contentDocument');

        if (origCW && origCW.get) {
          defineProtoGetter(iframeProto, 'contentWindow', function() {
            const childWin = origCW.get.call(this);
            if (isActive('aggressive') && childWin) {
              patchRealm(childWin);
            }
            return childWin;
          }, 'contentWindow');
        }
        if (origCD && origCD.get) {
          defineProtoGetter(iframeProto, 'contentDocument', function() {
            const childDoc = origCD.get.call(this);
            if (isActive('aggressive') && childDoc && childDoc.defaultView) {
              patchRealm(childDoc.defaultView);
            }
            return childDoc;
          }, 'contentDocument');
        }
      }

      if (typeof win.open === 'function') {
        const origOpen = win.open;
        const openProxy = new Proxy(origOpen, {
          apply(target, self, args) {
            const childWin = Reflect.apply(target, self, args);
            if (isActive('aggressive') && childWin) {
              patchRealm(childWin);
            }
            return childWin;
          }
        });
        registerNative(openProxy, origOpen, 'open');
        win.open = openProxy;
      }
    };

    patchRealm(window);
  }
}
