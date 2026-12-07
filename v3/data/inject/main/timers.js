{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        isActive,
        registerNative,
        wrapProtoMethod,
        realHidden,
        beforeVisibilityBlock
      } = ctx;

      /* Category H: rAF, IdleCallback, VideoFrameCallback & IntersectionObserver */
      {
        const rafMap = new Map();
        let nextRafId = 1;
        let lastRafTime = 0;

        const origRAF = win.requestAnimationFrame;
        const origCancelRAF = win.cancelAnimationFrame;

        if (typeof origRAF === 'function' && typeof origCancelRAF === 'function') {
          /* like native frames: every callback queued before the next timer frame runs in it,
             with one shared timestamp; callbacks queued during the frame go to the next one */
          let frame = null;
          const scheduleAsTimer = (id, cb) => {
            if (!frame) {
              const queue = frame = new Map();
              win.setTimeout(() => {
                frame = null;
                lastRafTime = Date.now();
                const ts = win.performance ? win.performance.now() : Date.now();
                for (const [qid, qcb] of queue) {
                  rafMap.delete(qid);
                  try {
                    qcb(ts);
                  }
                  catch (e) { // report like an uncaught error, but keep running the frame
                    win.setTimeout(() => {
                      throw e;
                    });
                  }
                }
              }, Math.max(0, 16 - (Date.now() - lastRafTime)));
            }
            frame.set(id, cb);
            rafMap.set(id, { type: 'timer', queue: frame });
          };

          /* native rAFs queued just before hiding would stall until visible; move them to timers */
          beforeVisibilityBlock.push(() => {
            if (!isActive() || !realHidden()) {
              return;
            }
            for (const [id, entry] of rafMap) {
              if (entry.type === 'raf') {
                Reflect.apply(origCancelRAF, win, [entry.realId]);
                scheduleAsTimer(id, entry.cb);
              }
            }
          });

          const rafProxy = new Proxy(origRAF, {
            apply(target, self, args) {
              const cb = args[0];
              if (typeof cb !== 'function') {
                return Reflect.apply(target, self, args);
              }
              const id = nextRafId++;
              if (isActive() && realHidden()) {
                scheduleAsTimer(id, cb);
              }
              else {
                const realId = Reflect.apply(target, self, [ts => {
                  if (!rafMap.has(id)) {
                    return;
                  }
                  rafMap.delete(id);
                  cb(ts);
                }]);
                rafMap.set(id, { type: 'raf', realId, cb });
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
                  entry.queue.delete(id);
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
    });
  }
}
