{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        Doc,
        isActive,
        defineProtoGetter,
        wrapOnEventSetter,
        suppressTargetEvent
      } = ctx;

      /* Category K (opt-in "clipboard"): Hide copy, cut, paste, contextmenu, selectstart,
         clipboard keyboard shortcuts, paste/cut beforeinput, InputEvent paste hints, and
         clipboardchange without calling preventDefault(), preserving native actions */
      const CLIPBOARD_EVENTS = ['copy', 'cut', 'paste', 'contextmenu', 'selectstart'];
      const INPUT_TYPE_MAP = {
        insertFromPaste: 'insertText',
        insertFromPasteAsQuotation: 'insertText',
        deleteByCut: 'deleteContentBackward'
      };
      const isClipboardProtected = () => isActive('clipboard');

      const stopOnly = e => {
        e.stopPropagation();
        e.stopImmediatePropagation();
      };

      for (const ev of CLIPBOARD_EVENTS) {
        win.addEventListener(ev, e => {
          if (isClipboardProtected()) {
            stopOnly(e);
          }
        }, true);
      }

      const isClipboardShortcut = e => {
        if (!e || typeof e.key !== 'string') {
          return false;
        }
        const key = e.key.toLowerCase();
        if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 'c' || key === 'v' || key === 'x')) {
          return true;
        }
        if (key === 'insert' && (e.ctrlKey || e.shiftKey) && !e.metaKey && !e.altKey) {
          return true;
        }
        return false;
      };
      const isShortcutProtected = e => isClipboardProtected() && isClipboardShortcut(e);

      for (const ev of ['keydown', 'keyup', 'keypress']) {
        win.addEventListener(ev, e => {
          if (isShortcutProtected(e)) {
            stopOnly(e);
          }
        }, true);
      }

      let origInputType = null;
      if (win.InputEvent && win.InputEvent.prototype) {
        origInputType = Object.getOwnPropertyDescriptor(win.InputEvent.prototype, 'inputType');
        if (origInputType && origInputType.get) {
          defineProtoGetter(win.InputEvent.prototype, 'inputType', function() {
            const val = origInputType.get.call(this);
            if (isClipboardProtected() && Object.prototype.hasOwnProperty.call(INPUT_TYPE_MAP, val)) {
              return INPUT_TYPE_MAP[val];
            }
            return val;
          }, 'inputType');
        }
        const origDataTransfer = Object.getOwnPropertyDescriptor(win.InputEvent.prototype, 'dataTransfer');
        if (origDataTransfer && origDataTransfer.get) {
          defineProtoGetter(win.InputEvent.prototype, 'dataTransfer', function() {
            if (!(this instanceof win.InputEvent)) {
              return origDataTransfer.get.call(this);
            }
            if (isClipboardProtected()) {
              return null;
            }
            return origDataTransfer.get.call(this);
          }, 'dataTransfer');
        }
      }

      const readRealInputType = e => {
        try {
          return origInputType && origInputType.get ? origInputType.get.call(e) : e?.inputType;
        }
        catch (err) {
          return e?.inputType;
        }
      };
      const isBeforeInputPaste = e =>
        isClipboardProtected() && Object.prototype.hasOwnProperty.call(INPUT_TYPE_MAP, readRealInputType(e));

      win.addEventListener('beforeinput', e => {
        if (isBeforeInputPaste(e)) {
          stopOnly(e);
        }
      }, true);

      for (const proto of [win.Window?.prototype, win, Doc.prototype, win.HTMLElement?.prototype]) {
        for (const ev of CLIPBOARD_EVENTS) {
          wrapOnEventSetter(proto, 'on' + ev, isClipboardProtected);
        }
        for (const ev of ['keydown', 'keyup', 'keypress']) {
          wrapOnEventSetter(proto, 'on' + ev, isShortcutProtected);
        }
        wrapOnEventSetter(proto, 'onbeforeinput', isBeforeInputPaste);
      }

      if (win.Clipboard && win.Clipboard.prototype) {
        suppressTargetEvent(win.Clipboard.prototype, 'clipboardchange', isClipboardProtected);
      }
    });
  }
}
