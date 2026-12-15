{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        Doc,
        INSTALLED,
        isActive,
        block,
        defineProtoGetter,
        wrapOnEventSetter,
        realHidden,
        beforeVisibilityBlock
      } = ctx;

      /* Category A1: Visibility & Prerendering Properties / Events */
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

      /* Pre-block hooks (e.g. WakeLock re-request) run before visibilitychange blocker */
      win.addEventListener('visibilitychange', e => {
        for (const fn of beforeVisibilityBlock) {
          try {
            fn(e);
          }
          catch (err) {}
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

      const isVisBlocked = () => isActive('visibility');
      for (const proto of [win.Window?.prototype, win, Doc.prototype]) {
        for (const ev of ['visibilitychange', ...['webkitvisibilitychange', 'mozvisibilitychange', 'msvisibilitychange', 'prerenderingchange']]) {
          wrapOnEventSetter(proto, 'on' + ev, isVisBlocked);
        }
      }
    });
  }
}
