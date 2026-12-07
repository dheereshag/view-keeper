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
        registerNative,
        defineProtoGetter,
        wrapProtoMethod,
        realHidden,
        beforeVisibilityBlock
      } = ctx;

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
    });
  }
}
