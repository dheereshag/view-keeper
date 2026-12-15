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
        wrapOnEventSetter,
        realHidden
      } = ctx;

      /* Category F1: Fullscreen Document Properties & Events */
      const origFsEl = Object.getOwnPropertyDescriptor(Doc.prototype, 'fullscreenElement') ||
        Object.getOwnPropertyDescriptor(Doc.prototype, 'webkitFullscreenElement') ||
        Object.getOwnPropertyDescriptor(Doc.prototype, 'mozFullScreenElement') ||
        Object.getOwnPropertyDescriptor(Doc.prototype, 'msFullscreenElement');

      let recordedFsElement = null;
      const readRealFsElement = () => {
        try {
          return origFsEl && origFsEl.get ? origFsEl.get.call(doc) : null;
        }
        catch (e) {
          return null;
        }
      };

      const isFullscreenSpoofed = () => isActive('fullscreen') && realHidden();
      const isFullscreenActiveSpoof = () => isFullscreenSpoofed() && Boolean(recordedFsElement);
      ctx.fullscreen = {
        isSpoofed: isFullscreenSpoofed,
        isActiveSpoof: isFullscreenActiveSpoof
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

      /* only record while visible; an exit that happens in the background is hidden */
      const onFsChange = e => {
        if (!realHidden()) {
          recordedFsElement = readRealFsElement();
        }
        else if (isFullscreenSpoofed()) {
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
      };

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
