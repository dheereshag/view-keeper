{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        isActive,
        registerNative,
        defineProtoGetter,
        wrapProtoMethod
      } = ctx;

      /* Category A2: Performance Visibility & Navigation Timing */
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
        if (name === 'hidden' && (type == null || type === 'visibility-state')) {
          return entries.filter(entry => !entry || entry.entryType !== 'visibility-state');
        }
        return entries.map(rewritePerfEntry);
      };

      const perfTarget = (win.Performance && win.Performance.prototype) || win.performance;
      if (perfTarget) {
        wrapProtoMethod(perfTarget, 'getEntries', {
          apply(target, self, args) {
            const res = Reflect.apply(target, self, args);
            return isActive('aggressive') ? filterPerfEntries(res) : res;
          }
        });
        wrapProtoMethod(perfTarget, 'getEntriesByType', {
          apply(target, self, args) {
            const res = Reflect.apply(target, self, args);
            return isActive('aggressive') ? filterPerfEntries(res, null, args[0]) : res;
          }
        });
        wrapProtoMethod(perfTarget, 'getEntriesByName', {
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
