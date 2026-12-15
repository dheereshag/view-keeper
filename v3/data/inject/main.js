{
  const REG = Symbol.for('__lwys_ctv_reg__');
  const reg = globalThis[REG];
  delete globalThis[REG];

  if (reg) {
    const { INSTALLED, patchers, frameMode } = reg;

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
      pip: true,
      timers: false
    };
    /* a third-party iframe stays inactive until isolated.js confirms that its top site is enabled */
    if (frameMode) {
      prefs.enabled = false;
    }

    const isActive = (key = null) => prefs.enabled && (key === null || Boolean(prefs[key]));

    const block = e => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };

    const patchedRealms = new WeakSet();
    const prefsCallbacks = new Set();
    let prefsReady = false; // false until isolated.js has delivered the stored prefs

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
          prefsReady = true;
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

      /* Wraps an on<event> handler property so the page handler is skipped when
         shouldSuppress(e) is true; the getter still returns the page's own function */
      const wrapOnEventSetter = (proto, prop, shouldSuppress) => {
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
            if (shouldSuppress(e)) {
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

      /* Events dispatched on objects outside the DOM tree (AudioContext, XRSession, ...)
         never pass the window capture blockers; events.js consults these rules in
         addEventListener, and the on<type> property is wrapped here */
      const targetRules = [];
      const suppressTargetEvent = (proto, type, check) => {
        targetRules.push({ proto, type, check });
        wrapOnEventSetter(proto, 'on' + type, check);
      };

      /* Save original descriptors before patching */
      const origVisState = Object.getOwnPropertyDescriptor(Doc.prototype, 'visibilityState');
      const origHidden = Object.getOwnPropertyDescriptor(Doc.prototype, 'hidden');
      const origHasFocus = Doc.prototype.hasFocus;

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

      const isDocOrWinTarget = target =>
        target === win ||
        target === doc ||
        target === doc.documentElement ||
        target === doc.body;

      const ctx = {
        win,
        doc,
        Doc,
        INSTALLED,
        frameMode: Boolean(frameMode),
        isActive,
        prefsReady: () => prefsReady,
        block,
        prefsCallbacks,
        registerNative,
        nativeSetTimeout: win.setTimeout, // captured before worker-timers.js or the page replace it
        wrapOnEventSetter,
        targetRules,
        suppressTargetEvent,
        defineProtoGetter,
        wrapProtoMethod,
        realHidden,
        realHasFocus,
        isDocOrWinTarget,
        beforeVisibilityBlock: [],
        patchRealm
      };

      for (const patcher of patchers) {
        patcher(ctx);
      }
    };

    patchRealm(window);
  }
}
