{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        doc,
        Doc,
        isActive,
        block,
        prefsCallbacks,
        defineProtoGetter,
        wrapProtoMethod,
        wrapOnEventSetter,
        nativeSetTimeout,
        realHidden
      } = ctx;

      /* Category F1: Fullscreen Document Properties & Events */
      const origFsEl = Object.getOwnPropertyDescriptor(Doc.prototype, 'fullscreenElement') ||
        Object.getOwnPropertyDescriptor(Doc.prototype, 'webkitFullscreenElement') ||
        Object.getOwnPropertyDescriptor(Doc.prototype, 'mozFullScreenElement') ||
        Object.getOwnPropertyDescriptor(Doc.prototype, 'msFullscreenElement');

      let recordedFsElement = null;
      let pageExiting = false;
      const readRealFsElement = () => {
        try {
          return origFsEl && origFsEl.get ? origFsEl.get.call(doc) : null;
        }
        catch (e) {
          return null;
        }
      };

      const isFullscreenSpoofed = () => isActive('fullscreen') && (
        realHidden() || (Boolean(recordedFsElement) && !readRealFsElement())
      );
      const isFullscreenActiveSpoof = () => isFullscreenSpoofed() && Boolean(recordedFsElement);
      ctx.fullscreen = {
        isSpoofed: isFullscreenSpoofed,
        isActiveSpoof: isFullscreenActiveSpoof,
        isRealFullscreen: () => Boolean(readRealFsElement())
      };

      const fsElGetter = function() {
        if (!(this instanceof Doc)) {
          throw new TypeError('Illegal invocation');
        }
        return isFullscreenSpoofed() ? recordedFsElement : readRealFsElement();
      };
      const fsBoolGetter = function() {
        if (!(this instanceof Doc)) {
          throw new TypeError('Illegal invocation');
        }
        return Boolean(isFullscreenSpoofed() ? recordedFsElement : readRealFsElement());
      };

      const fsElProps = ['fullscreenElement', 'webkitFullscreenElement', 'mozFullScreenElement', 'msFullscreenElement'];
      const fsBoolProps = ['fullscreen', 'webkitIsFullScreen', 'mozFullScreen'];

      /* record enters and page-initiated exits; background or Escape exits stay hidden */
      const onFsChange = e => {
        const realEl = readRealFsElement();
        if (realEl) {
          recordedFsElement = realEl;
          return;
        }
        if (pageExiting) {
          recordedFsElement = null;
          pageExiting = false;
          ctx.refreshWindowMetrics?.();
          return;
        }
        if (isFullscreenSpoofed()) {
          block(e);
        }
      };
      const onFsError = e => {
        if (isFullscreenSpoofed()) {
          block(e);
        }
      };

      const fsEvents = ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'msfullscreenchange'];
      const fsErrorEvents = ['fullscreenerror', 'webkitfullscreenerror', 'mozfullscreenerror', 'msfullscreenerror'];

      let fsInstalled = false;
      const savedFsDescriptors = new Map();

      const installFullscreen = () => {
        if (fsInstalled) {
          return;
        }
        fsInstalled = true;
        recordedFsElement = readRealFsElement();
        for (const prop of fsElProps) {
          savedFsDescriptors.set(prop, Object.getOwnPropertyDescriptor(Doc.prototype, prop));
          defineProtoGetter(Doc.prototype, prop, fsElGetter, prop);
        }
        for (const prop of fsBoolProps) {
          savedFsDescriptors.set(prop, Object.getOwnPropertyDescriptor(Doc.prototype, prop));
          defineProtoGetter(Doc.prototype, prop, fsBoolGetter, prop);
        }
        for (const ev of fsEvents) {
          win.addEventListener(ev, onFsChange, true);
        }
        for (const ev of fsErrorEvents) {
          win.addEventListener(ev, onFsError, true);
        }
      };

      const uninstallFullscreen = () => {
        if (!fsInstalled) {
          return;
        }
        fsInstalled = false;
        for (const ev of fsEvents) {
          win.removeEventListener(ev, onFsChange, true);
        }
        for (const ev of fsErrorEvents) {
          win.removeEventListener(ev, onFsError, true);
        }
        for (const [prop, desc] of savedFsDescriptors) {
          if (desc) {
            Object.defineProperty(Doc.prototype, prop, desc);
          }
        }
        savedFsDescriptors.clear();
        recordedFsElement = null;
        pageExiting = false;
      };

      for (const method of ['exitFullscreen', 'webkitExitFullscreen', 'mozCancelFullScreen', 'msExitFullscreen']) {
        wrapProtoMethod(Doc.prototype, method, {
          apply(target, self, args) {
            if (!(self instanceof Doc) || !isActive('fullscreen')) {
              return Reflect.apply(target, self, args);
            }
            if (recordedFsElement && !readRealFsElement()) {
              recordedFsElement = null;
              ctx.refreshWindowMetrics?.();
              pageExiting = true;
              try {
                if (typeof win.Event === 'function') {
                  doc.dispatchEvent(new win.Event('fullscreenchange', { bubbles: true }));
                  win.dispatchEvent(new win.Event('resize'));
                }
              }
              catch (e) {}
              finally {
                pageExiting = false;
              }
              return Promise.resolve();
            }
            pageExiting = true;
            try {
              const res = Reflect.apply(target, self, args);
              if (res && typeof res.then === 'function') {
                return res.then(
                  val => {
                    if (!readRealFsElement()) {
                      recordedFsElement = null;
                      ctx.refreshWindowMetrics?.();
                    }
                    return val;
                  },
                  err => {
                    pageExiting = false;
                    throw err;
                  }
                ).finally(() => {
                  Reflect.apply(nativeSetTimeout, win, [() => { pageExiting = false; }, 0]);
                });
              }
              if (!readRealFsElement()) {
                recordedFsElement = null;
                ctx.refreshWindowMetrics?.();
              }
              return res;
            }
            catch (err) {
              pageExiting = false;
              throw err;
            }
          }
        });
      }

      const syncFullscreen = () => {
        if (isActive('fullscreen')) {
          installFullscreen();
        }
        else {
          uninstallFullscreen();
        }
      };
      syncFullscreen();
      prefsCallbacks.add(syncFullscreen);

      for (const proto of [win.Window?.prototype, win, Doc.prototype]) {
        for (const ev of [...fsEvents, ...fsErrorEvents]) {
          wrapOnEventSetter(proto, 'on' + ev, isFullscreenSpoofed);
        }
      }
    });
  }
}
