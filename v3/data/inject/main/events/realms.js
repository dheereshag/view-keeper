{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        isActive,
        registerNative,
        defineProtoGetter,
        patchRealm
      } = ctx;

      /* Category I2: Patch same-origin child realms (about:blank iframes & window.open) */
      if (win.HTMLIFrameElement && win.HTMLIFrameElement.prototype) {
        const iframeProto = win.HTMLIFrameElement.prototype;
        const origCW = Object.getOwnPropertyDescriptor(iframeProto, 'contentWindow');
        const origCD = Object.getOwnPropertyDescriptor(iframeProto, 'contentDocument');

        if (origCW && origCW.get) {
          defineProtoGetter(iframeProto, 'contentWindow', function() {
            const childWin = origCW.get.call(this);
            if (isActive('aggressive') && childWin) {
              patchRealm(childWin);
            }
            return childWin;
          }, 'contentWindow');
        }
        if (origCD && origCD.get) {
          defineProtoGetter(iframeProto, 'contentDocument', function() {
            const childDoc = origCD.get.call(this);
            if (isActive('aggressive') && childDoc && childDoc.defaultView) {
              patchRealm(childDoc.defaultView);
            }
            return childDoc;
          }, 'contentDocument');
        }
      }

      if (typeof win.open === 'function') {
        const origOpen = win.open;
        const openProxy = new Proxy(origOpen, {
          apply(target, self, args) {
            const childWin = Reflect.apply(target, self, args);
            if (isActive('aggressive') && childWin) {
              patchRealm(childWin);
            }
            return childWin;
          }
        });
        registerNative(openProxy, origOpen, 'open');
        win.open = openProxy;
      }
    });
  }
}
