{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        isActive,
        registerNative,
        realHidden,
        beforeVisibilityBlock
      } = ctx;

      /* Category H1: requestAnimationFrame */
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
    });
  }
}
