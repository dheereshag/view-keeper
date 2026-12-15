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
        defineProtoGetter,
        wrapOnEventSetter,
        realHidden,
        realHasFocus,
        isDocOrWinTarget
      } = ctx;

      /* Category C: Mouse, Pointer & Pointer Lock */
      for (const ev of ['mouseleave', 'pointerleave', 'mouseenter', 'pointerenter']) {
        win.addEventListener(ev, e => {
          if (isActive('mouseleave') && (isDocOrWinTarget(e.target) || e.relatedTarget === null)) {
            block(e);
          }
        }, true);
      }

      /* the pointer coming back into the window after leaving it; touch pointers always
         arrive with no related target, and so does the first hover after load */
      const leftWindow = { mouseover: false, pointerover: false };
      const fromOutside = e => e.relatedTarget === null && e.pointerType !== 'touch';

      for (const [ev, over] of [['mouseout', 'mouseover'], ['pointerout', 'pointerover']]) {
        win.addEventListener(ev, e => {
          if (fromOutside(e)) {
            leftWindow[over] = true;
          }
          if (
            isActive('mouseout') &&
            (e.relatedTarget === null || e.target === doc || e.target === doc.documentElement || e.target === doc.body)
          ) {
            block(e);
          }
        }, true);
      }

      for (const ev of ['mouseover', 'pointerover']) {
        win.addEventListener(ev, e => {
          if (fromOutside(e) && leftWindow[ev]) {
            leftWindow[ev] = false;
            if (isActive('mouseout')) {
              block(e);
            }
          }
        }, true);
      }

      const isLeaveBoundary = e => Boolean(e) && isActive('mouseleave') && (isDocOrWinTarget(e.target) || e.relatedTarget === null);
      const isOutBoundary = e => Boolean(e) && isActive('mouseout') && (e.relatedTarget === null || isDocOrWinTarget(e.target));
      const isOverBoundary = e => Boolean(e) && isActive('mouseout') && fromOutside(e) && leftWindow.mouseover;
      for (const proto of [win.Window?.prototype, win, Doc.prototype, win.HTMLElement?.prototype]) {
        wrapOnEventSetter(proto, 'onmouseleave', isLeaveBoundary);
        wrapOnEventSetter(proto, 'onmouseenter', isLeaveBoundary);
        wrapOnEventSetter(proto, 'onmouseout', isOutBoundary);
        wrapOnEventSetter(proto, 'onmouseover', isOverBoundary);
      }

      win.addEventListener('lostpointercapture', e => {
        if (isActive('pointercapture') && (!realHasFocus() || realHidden())) {
          block(e);
        }
      }, true);

      let lastPointerLockElement = null;
      const origPointerLockEl = Object.getOwnPropertyDescriptor(Doc.prototype, 'pointerLockElement') ||
        Object.getOwnPropertyDescriptor(Doc.prototype, 'webkitPointerLockElement') ||
        Object.getOwnPropertyDescriptor(Doc.prototype, 'mozPointerLockElement');

      const realPointerLockElement = () => {
        try {
          return origPointerLockEl && origPointerLockEl.get ? origPointerLockEl.get.call(doc) : null;
        }
        catch (e) {
          return null;
        }
      };

      for (const prop of ['pointerLockElement', 'webkitPointerLockElement', 'mozPointerLockElement']) {
        const origDesc = Object.getOwnPropertyDescriptor(Doc.prototype, prop);
        if (origDesc || prop === 'pointerLockElement') {
          defineProtoGetter(Doc.prototype, prop, function() {
            if (!(this instanceof Doc)) {
              throw new TypeError('Illegal invocation');
            }
            if (isActive('pointercapture') && realHidden()) {
              return lastPointerLockElement;
            }
            return origDesc && origDesc.get ? origDesc.get.call(this) : realPointerLockElement();
          }, prop);
        }
      }

      win.addEventListener('pointerlockchange', e => {
        if (!realHidden()) {
          lastPointerLockElement = realPointerLockElement();
        }
        else if (isActive('pointercapture')) {
          block(e);
        }
      }, true);

      win.addEventListener('pointerlockerror', e => {
        if (isActive('pointercapture') && realHidden()) {
          block(e);
        }
      }, true);
    });
  }
}
