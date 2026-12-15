{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        Doc,
        isActive,
        block,
        registerNative,
        wrapProtoMethod,
        wrapOnEventSetter,
        fullscreen
      } = ctx;

      /* Category F2: Fullscreen Media Queries, Viewport Resize, Screens & Keyboard Lock */
      const isFullscreenActiveSpoof = () => Boolean(fullscreen && fullscreen.isActiveSpoof());

      if (typeof win.matchMedia === 'function') {
        const origMatchMedia = win.matchMedia;
        const matchMediaProxy = new Proxy(origMatchMedia, {
          apply(target, self, args) {
            const mql = Reflect.apply(target, self, args);
            if (
              isFullscreenActiveSpoof() &&
              typeof args[0] === 'string' &&
              /\(\s*display-mode\s*:\s*fullscreen\s*\)/i.test(args[0]) &&
              mql
            ) {
              return new Proxy(mql, {
                get(t, prop) {
                  if (prop === 'matches') {
                    return true;
                  }
                  const val = Reflect.get(t, prop, t);
                  return typeof val === 'function' ? val.bind(t) : val;
                },
                /* the default trap would call native setters with the proxy as receiver */
                set(t, prop, value) {
                  return Reflect.set(t, prop, value, t);
                }
              });
            }
            return mql;
          }
        });
        registerNative(matchMediaProxy, origMatchMedia, 'matchMedia');
        win.matchMedia = matchMediaProxy;
      }

      win.addEventListener('resize', e => {
        if (isFullscreenActiveSpoof()) {
          block(e);
        }
      }, true);
      if (win.visualViewport && typeof win.visualViewport.addEventListener === 'function') {
        win.visualViewport.addEventListener('resize', e => {
          if (isFullscreenActiveSpoof()) {
            block(e);
          }
        }, true);
      }

      for (const ev of ['screenschange', 'currentscreenchange']) {
        win.addEventListener(ev, e => {
          if (isFullscreenActiveSpoof()) {
            block(e);
          }
        }, true);
      }
      if (win.screen && typeof win.screen.addEventListener === 'function') {
        for (const ev of ['change', 'screenschange', 'currentscreenchange']) {
          win.screen.addEventListener(ev, e => {
            if (isFullscreenActiveSpoof()) {
              block(e);
            }
          }, true);
        }
      }

      if (win.Keyboard && win.Keyboard.prototype) {
        wrapProtoMethod(win.Keyboard.prototype, 'lock', {
          apply(target, self, args) {
            if (isFullscreenActiveSpoof()) {
              return Promise.resolve();
            }
            return Reflect.apply(target, self, args);
          }
        });
        wrapProtoMethod(win.Keyboard.prototype, 'unlock', {
          apply(target, self, args) {
            if (isFullscreenActiveSpoof()) {
              return undefined;
            }
            return Reflect.apply(target, self, args);
          }
        });
      }

      const isEscapeKey = e => Boolean(e) && (e.key === 'Escape' || e.code === 'Escape');
      const isEscapeHidden = e => isActive('fullscreen') && isEscapeKey(e) && (
        Boolean(fullscreen && fullscreen.isActiveSpoof()) ||
        Boolean(fullscreen && fullscreen.isRealFullscreen && fullscreen.isRealFullscreen())
      );
      for (const ev of ['keydown', 'keyup', 'keypress']) {
        win.addEventListener(ev, e => {
          if (isEscapeHidden(e)) {
            e.stopPropagation();
            e.stopImmediatePropagation();
          }
        }, true);
      }
      for (const proto of [win.Window?.prototype, win, Doc.prototype, win.HTMLElement?.prototype]) {
        for (const ev of ['keydown', 'keyup', 'keypress']) {
          wrapOnEventSetter(proto, 'on' + ev, isEscapeHidden);
        }
      }
    });
  }
}
