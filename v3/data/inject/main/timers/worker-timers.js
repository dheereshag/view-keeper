{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        frameMode,
        isActive,
        prefsReady,
        prefsCallbacks,
        wrapProtoMethod,
        workerTimers
      } = ctx;

      /* Category J2: setTimeout/setInterval Worker Timer Wrappers */
      if (!workerTimers) {
        return;
      }

      const { records, useWorker, place, unplace, setNative } = workerTimers;
      let nextId = 1e9; // far from the native ids

      /* intervals made before the prefs arrive are tracked too, so a page-load
         setInterval can still move to the worker once "timers" turns out to be on */
      const setter = repeat => ({
        apply(target, self, args) {
          if (
            typeof args[0] !== 'function' ||
            !(isActive('timers') || (!frameMode && repeat && !prefsReady()))
          ) {
            return Reflect.apply(target, self, args);
          }
          const [cb, delay, ...rest] = args;
          const id = nextId++;
          const record = { cb, args: rest, delay: Number(delay) || 0, repeat, inWorker: false, nativeId: null, last: -Infinity };
          records.set(id, record);
          place(id, record);
          return id;
        }
      });

      const clearer = {
        apply(target, self, args) {
          const record = records.get(args[0]);
          if (record) {
            records.delete(args[0]);
            unplace(args[0], record);
            return undefined;
          }
          return Reflect.apply(target, self, args);
        }
      };

      /* move tracked timers between the worker and native timers when the option changes */
      prefsCallbacks.add(() => {
        if (records.size === 0) {
          return;
        }
        const toWorker = useWorker();
        for (const [id, record] of records) {
          if (record.inWorker !== toWorker) {
            unplace(id, record);
            place(id, record);
          }
        }
      });

      setNative({
        setTimeout: wrapProtoMethod(win, 'setTimeout', setter(false)),
        setInterval: wrapProtoMethod(win, 'setInterval', setter(true)),
        clearTimeout: wrapProtoMethod(win, 'clearTimeout', clearer),
        clearInterval: wrapProtoMethod(win, 'clearInterval', clearer)
      });
    });
  }
}
