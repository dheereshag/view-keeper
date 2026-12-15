{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.core.DEFAULT_PREFS = {
      enabled: true,
      blur: true,
      focus: true,
      redirect: true,
      mouseleave: true,
      mouseout: true,
      visibility: true,
      pointercapture: true,
      fullscreen: false,
      aggressive: true,
      lifecycle: true,
      wakelock: true,
      pip: true,
      timers: false,
      clipboard: false
    };

    /* One-time MessageChannel handshake with isolated.js */
    reg.core.attachHandshake = ({ win, prefs, block, onReady }) => {
      const onHandshake = e => {
        if (
          e.source !== win ||
          !e.data ||
          e.data.__lwysCtv !== true ||
          !e.ports ||
          !e.ports[0]
        ) {
          return;
        }
        block(e);
        win.removeEventListener('message', onHandshake, true);
        const port = e.ports[0];
        port.onmessage = msg => {
          if (msg.data && msg.data.type === 'prefs' && msg.data.prefs) {
            Object.assign(prefs, msg.data.prefs);
            onReady();
          }
        };
        port.start?.();
      };
      win.addEventListener('message', onHandshake, true);
    };
  }
}
