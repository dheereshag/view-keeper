{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        isActive,
        block,
        registerNative,
        wrapProtoMethod,
        realHidden,
        beforeVisibilityBlock
      } = ctx;

      /* Category G2: Screen Wake Lock API */
      /* one record per page-held lock; record.sentinel is the live (possibly re-acquired) sentinel */
      const wakeLockRecords = new Set();
      let origWakeLockRequest = null;

      const track = (record, sentinel) => {
        record.sentinel = sentinel;
        record.released = false;
        if (sentinel && typeof sentinel.addEventListener === 'function') {
          sentinel.addEventListener('release', e => {
            if (record.sentinel !== sentinel) {
              return;
            }
            record.released = true;
            /* a release the page asked for (record no longer tracked) is not hidden from it */
            if (wakeLockRecords.has(record) && isActive('wakelock') && realHidden()) {
              block(e);
            }
          }, true);
        }
      };

      beforeVisibilityBlock.push(() => {
        if (!realHidden() && isActive('wakelock') && origWakeLockRequest && win.navigator?.wakeLock) {
          for (const record of wakeLockRecords) {
            if (!record.released) {
              continue;
            }
            record.released = false; // in flight; avoids a duplicate request
            origWakeLockRequest.call(win.navigator.wakeLock, record.type).then(sentinel => {
              if (!wakeLockRecords.has(record)) { // the page released it meanwhile
                sentinel.release().catch(() => {});
                return;
              }
              const onrelease = record.sentinel?.onrelease;
              track(record, sentinel);
              if (onrelease) {
                sentinel.onrelease = onrelease;
              }
            }).catch(() => {
              record.released = true;
            });
          }
        }
      });

      const wakeLockTarget = (win.WakeLock && win.WakeLock.prototype)
        ? win.WakeLock.prototype
        : win.navigator?.wakeLock;
      if (wakeLockTarget && typeof wakeLockTarget.request === 'function') {
        origWakeLockRequest = wakeLockTarget.request;
        wrapProtoMethod(wakeLockTarget, 'request', {
          apply(target, self, args) {
            const type = args[0] || 'screen';
            return Reflect.apply(target, self, args).then(sentinel => {
              if (!sentinel) {
                return sentinel;
              }
              const record = { type };
              track(record, sentinel);
              wakeLockRecords.add(record);
              return new Proxy(sentinel, {
                get(t, prop) {
                  const live = record.sentinel;
                  if (prop === 'released' && wakeLockRecords.has(record) && isActive('wakelock') && realHidden()) {
                    return false;
                  }
                  if (prop === 'release') {
                    /* a page-initiated release ends tracking: never re-request it;
                       built once so that lock.release === lock.release */
                    record.release ||= registerNative(() => {
                      wakeLockRecords.delete(record);
                      return record.sentinel.release();
                    }, live.release, 'release');
                    return record.release;
                  }
                  const val = Reflect.get(live, prop, live);
                  return typeof val === 'function' ? val.bind(live) : val;
                },
                set(t, prop, value) {
                  return Reflect.set(record.sentinel, prop, value, record.sentinel);
                }
              });
            });
          }
        });
      }
    });
  }
}
