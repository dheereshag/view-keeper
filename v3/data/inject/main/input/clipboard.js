{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        Doc,
        isActive,
        wrapOnEventSetter
      } = ctx;

      /* Category K (opt-in "clipboard"): Hide copy, cut, paste, contextmenu, and
         selectstart events from page listeners without calling preventDefault(),
         so native browser copy/paste/selection/right-click continue working */
      const CLIPBOARD_EVENTS = ['copy', 'cut', 'paste', 'contextmenu', 'selectstart'];
      const isClipboardProtected = () => isActive('clipboard');

      for (const ev of CLIPBOARD_EVENTS) {
        win.addEventListener(ev, e => {
          if (isClipboardProtected()) {
            e.stopPropagation();
            e.stopImmediatePropagation();
          }
        }, true);
      }

      for (const proto of [win.Window?.prototype, win, Doc.prototype, win.HTMLElement?.prototype]) {
        for (const ev of CLIPBOARD_EVENTS) {
          wrapOnEventSetter(proto, 'on' + ev, isClipboardProtected);
        }
      }
    });
  }
}
