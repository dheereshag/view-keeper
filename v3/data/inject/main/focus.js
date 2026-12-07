{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        doc,
        Doc,
        isActive,
        block,
        registerNative,
        defineProtoGetter,
        wrapProtoMethod,
        realHidden,
        realHasFocus,
        isDocOrWinTarget
      } = ctx;

      /* Category B: Focus & Blur */
      const origActiveElement = Object.getOwnPropertyDescriptor(Doc.prototype, 'activeElement');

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
    });
  }
}
