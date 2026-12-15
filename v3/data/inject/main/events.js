{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        doc,
        isActive,
        registerNative,
        defineProtoGetter,
        wrapProtoMethod,
        targetRules,
        patchRealm
      } = ctx;

      /* Category I: EventTarget.prototype.addEventListener & Child Realms */
      if (win.EventTarget && win.EventTarget.prototype) {
        const listenerWrappers = new WeakMap();
        const SUPPRESSED_EVENTS = {
          visibilitychange: () => isActive('visibility'),
          webkitvisibilitychange: () => isActive('visibility'),
          mozvisibilitychange: () => isActive('visibility'),
          msvisibilitychange: () => isActive('visibility'),
          prerenderingchange: () => isActive('visibility'),
          freeze: () => isActive('lifecycle'),
          resume: () => isActive('lifecycle'),
          pagehide: () => isActive('lifecycle')
        };

        /* the suppression check for this target and type, or null */
        const checkFor = (self, type) => {
          if ((self === win || self === doc) && SUPPRESSED_EVENTS[type]) {
            return SUPPRESSED_EVENTS[type];
          }
          for (const rule of targetRules) {
            if (rule.type === type && rule.proto.isPrototypeOf(self)) {
              return rule.check;
            }
          }
          return null;
        };
        const isListener = l => typeof l === 'function' || (l !== null && typeof l === 'object');

        wrapProtoMethod(win.EventTarget.prototype, 'addEventListener', {
          apply(target, self, args) {
            const [type, listener, options] = args;
            if (isActive() && type === 'unload' && (self === win || self === doc)) {
              try {
                const policy = doc.permissionsPolicy || doc.featurePolicy;
                if (policy && typeof policy.allowsFeature === 'function' && policy.allowsFeature('unload') === false) {
                  return;
                }
              }
              catch (e) {}
            }
            const check = isListener(listener) ? checkFor(self, type) : null;
            if (check) {
              /* one wrapper per listener and check, so the same function added for
                 different types or kinds of target never shares a check */
              let byCheck = listenerWrappers.get(listener);
              if (!byCheck) {
                byCheck = new Map();
                listenerWrappers.set(listener, byCheck);
              }
              let wrapped = byCheck.get(check);
              if (!wrapped) {
                wrapped = function(e) {
                  if (check()) {
                    return;
                  }
                  return typeof listener === 'function' ? listener.call(this, e) : listener.handleEvent(e);
                };
                byCheck.set(check, wrapped);
              }
              return Reflect.apply(target, self, [type, wrapped, options]);
            }
            return Reflect.apply(target, self, args);
          }
        });

        wrapProtoMethod(win.EventTarget.prototype, 'removeEventListener', {
          apply(target, self, args) {
            const [type, listener, options] = args;
            const check = isListener(listener) ? checkFor(self, type) : null;
            if (check) {
              const wrapped = listenerWrappers.get(listener)?.get(check);
              if (wrapped) {
                return Reflect.apply(target, self, [type, wrapped, options]);
              }
            }
            return Reflect.apply(target, self, args);
          }
        });
      }

      /* Patch same-origin child realms (about:blank iframes & window.open) */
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
