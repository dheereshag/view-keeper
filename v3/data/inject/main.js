{
  const REG = Symbol.for('__lwys_ctv_reg__');
  const reg = globalThis[REG];
  delete globalThis[REG];

  if (reg) {
    const { INSTALLED, patchers } = reg;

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
        isActive,
        block,
        prefsCallbacks,
        registerNative,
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
