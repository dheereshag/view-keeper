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
        wrapProtoMethod
      } = ctx;

      /* Category J (opt-in "timers"): Chrome throttles timers in hidden tabs to once per
         second, later once per minute. Dedicated workers are not throttled, so while the
         option is on, function timers are scheduled in a small worker that posts ticks back.
         If the worker cannot start (CSP worker-src, Trusted Types, ...) everything falls
         back to the native timers. */
      if (typeof win.Worker !== 'function' || typeof win.Blob !== 'function' || typeof win.URL?.createObjectURL !== 'function') {
        return;
      }

      const WORKER_SRC = `const timers = new Map();
onmessage = ({data: d}) => {
  if (d.cmd === 'set') {
    timers.set(d.id, (d.repeat ? setInterval : setTimeout)(() => {
      if (!d.repeat) {
        timers.delete(d.id);
      }
      postMessage(d.id);
    }, d.delay));
  }
  else {
    clearTimeout(timers.get(d.id));
    timers.delete(d.id);
  }
};`;

      /* id -> { cb, args, delay, repeat, inWorker, nativeId, last } */
      const records = new Map();
      let nextId = 1e9; // far from the native ids
      let worker = null;
      let failed = false;
      let native; // { setTimeout, setInterval, clearTimeout, clearInterval }
      const perf = win.performance;
      const now = () => perf.now(); // monotonic, unlike Date.now()

      const fire = id => {
        const record = records.get(id);
        if (!record) {
          return;
        }
        if (record.repeat) {
          /* ticks that queued up while the page was busy run once, as native intervals do */
          const t = now();
          if (t - record.last < record.delay / 2) {
            return;
          }
          record.last = t;
        }
        else {
          records.delete(id);
        }
        record.cb.apply(win, record.args);
      };

      const runNative = (id, record) => {
        record.inWorker = false;
        record.nativeId = Reflect.apply(record.repeat ? native.setInterval : native.setTimeout, win, [() => fire(id), record.delay]);
      };

      const fail = () => {
        failed = true;
        try {
          worker?.terminate();
        }
        catch (e) {}
        worker = null;
        for (const [id, record] of records) {
          if (record.inWorker) {
            runNative(id, record);
          }
        }
      };

      const useWorker = () => {
        if (!isActive('timers') || failed) {
          return false;
        }
        if (!worker) {
          try {
            const url = win.URL.createObjectURL(new win.Blob([WORKER_SRC], { type: 'text/javascript' }));
            try {
              worker = new win.Worker(url);
            }
            finally {
              win.URL.revokeObjectURL(url);
            }
            worker.onmessage = e => fire(e.data);
            worker.onerror = fail;
          }
          catch (e) {
            fail();
            return false;
          }
        }
        return true;
      };

      const place = (id, record) => {
        if (useWorker()) {
          record.inWorker = true;
          worker.postMessage({ cmd: 'set', id, delay: record.delay, repeat: record.repeat });
        }
        else {
          runNative(id, record);
        }
      };

      const unplace = (id, record) => {
        if (record.inWorker) {
          worker?.postMessage({ cmd: 'clear', id });
        }
        else {
          Reflect.apply(record.repeat ? native.clearInterval : native.clearTimeout, win, [record.nativeId]);
        }
      };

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

      native = {
        setTimeout: wrapProtoMethod(win, 'setTimeout', setter(false)),
        setInterval: wrapProtoMethod(win, 'setInterval', setter(true)),
        clearTimeout: wrapProtoMethod(win, 'clearTimeout', clearer),
        clearInterval: wrapProtoMethod(win, 'clearInterval', clearer)
      };
    });
  }
}
