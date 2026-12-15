{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.core.createRealmHelpers = ({ win, doc, Doc, registerNative }) => {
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
         never pass the window capture blockers; events/listeners.js consults these rules
         in addEventListener, and the on<type> property is wrapped here */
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

      return {
        wrapOnEventSetter,
        targetRules,
        suppressTargetEvent,
        realHidden,
        realHasFocus,
        isDocOrWinTarget
      };
    };
  }
}
