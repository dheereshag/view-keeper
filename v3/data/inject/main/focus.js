{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        Doc,
        isActive,
        block,
        defineProtoGetter,
        wrapProtoMethod,
        wrapOnEventSetter,
        nativeSetTimeout,
        realHidden,
        realHasFocus,
        isDocOrWinTarget
      } = ctx;

      /* Category B: Focus & Blur */
      const origActiveElement = Object.getOwnPropertyDescriptor(Doc.prototype, 'activeElement');

      wrapProtoMethod(Doc.prototype, 'hasFocus', {
        apply(target, self, args) {
          if (!(self instanceof Doc)) {
            throw new TypeError('Illegal invocation');
          }
          if (isActive('focus')) {
            return true;
          }
          return Reflect.apply(target, self, args);
        }
      });

      /* Real window focus state. When the window loses focus, the focused element gets
         blur/focusout; when it comes back, the element gets focus/focusin right after the
         window's focus event, by which time document.hasFocus() is already true again.
         windowFocusLost stays set until the task after the window regains focus. Focus
         moving into a child frame also blurs the window, but the document keeps focus.
         Registered before the blockers below, which stop propagation. */
      let windowFocusLost = false;
      let focusSeq = 0;
      win.addEventListener('blur', e => {
        if (e.target === win) {
          focusSeq++;
          windowFocusLost = !realHasFocus();
        }
      }, true);
      win.addEventListener('focus', e => {
        if (e.target === win) {
          const seq = ++focusSeq;
          Reflect.apply(nativeSetTimeout, win, [() => {
            if (seq === focusSeq) {
              windowFocusLost = false;
            }
          }, 0]);
        }
      }, true);

      /* the event is about the window/document, or an element-level side effect of the
         window losing or regaining focus (no related element inside the page) */
      const isWindowFocusEvent = e => Boolean(e) && (
        isDocOrWinTarget(e.target) ||
        (e.relatedTarget === null && (!realHasFocus() || windowFocusLost))
      );

      const FOCUS_EVENTS = [['focus', 'focus'], ['focusin', 'focus'], ['blur', 'blur'], ['focusout', 'blur']];
      for (const [type, pref] of FOCUS_EVENTS) {
        win.addEventListener(type, e => {
          if (isActive(pref) && isWindowFocusEvent(e)) {
            block(e);
          }
        }, true);
      }

      if (origActiveElement) {
        defineProtoGetter(Doc.prototype, 'activeElement', function() {
          if (!(this instanceof Doc)) {
            throw new TypeError('Illegal invocation');
          }
          const real = origActiveElement.get ? origActiveElement.get.call(this) : null;
          if (isActive('focus') && !real && (!realHasFocus() || realHidden())) {
            return this.body || this.documentElement || null;
          }
          return real;
        }, 'activeElement');
      }

      for (const proto of [win.Window?.prototype, win, Doc.prototype]) {
        for (const [type, pref] of FOCUS_EVENTS) {
          wrapOnEventSetter(proto, 'on' + type, e => isActive(pref) && isWindowFocusEvent(e));
        }
      }
    });
  }
}
