{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.core.createStealth = (win, isActive) => {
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

      return { registerNative, defineProtoGetter, wrapProtoMethod };
    };
  }
}
