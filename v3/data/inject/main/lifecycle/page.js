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
        wrapOnEventSetter,
        realHidden,
        beforeVisibilityBlock
      } = ctx;

      /* Category D: Lifecycle & Navigation Redirects */
      for (const ev of ['freeze', 'resume', 'pagehide']) {
        win.addEventListener(ev, e => {
          if (isActive('lifecycle')) {
            block(e);
          }
        }, true);
      }
      win.addEventListener('pageshow', e => {
        if (isActive('lifecycle') && e.persisted === true) {
          block(e);
        }
      }, true);

      for (const proto of [win.Window?.prototype, win, Doc.prototype]) {
        for (const ev of ['freeze', 'resume', 'pagehide']) {
          wrapOnEventSetter(proto, 'on' + ev, () => isActive('lifecycle'));
        }
        wrapOnEventSetter(proto, 'onpageshow', e => isActive('lifecycle') && e?.persisted === true);
      }

      const neutralizeMetaRefresh = () => {
        if (!isActive('redirect') || !realHidden() || !doc.querySelectorAll) {
          return;
        }
        try {
          const metas = doc.querySelectorAll('meta[http-equiv="refresh" i]');
          for (const meta of metas) {
            if (meta.hasAttribute('content')) {
              meta.setAttribute('data-lwys-content', meta.getAttribute('content'));
              meta.removeAttribute('content');
            }
          }
        }
        catch (e) {}
      };

      if (win === win.top && typeof win.navigation !== 'undefined') {
        let redirectHref = null;
        const onBeforeUnload = e => {
          if (redirectHref && isActive('redirect') && realHidden()) {
            e.preventDefault();
            e.returnValue = 'no';
          }
        };
        win.navigation.addEventListener('navigate', e => {
          if (
            isActive('redirect') &&
            realHidden() &&
            (e.navigationType === 'reload' || e.navigationType === 'push' || e.navigationType === 'replace')
          ) {
            if (e.cancelable) {
              e.preventDefault();
            }
            else {
              redirectHref = e.destination ? e.destination.url : 'blocked';
              win.addEventListener('beforeunload', onBeforeUnload);
            }
          }
        });
        /* runs before the visibilitychange blocker, which would otherwise stop it */
        beforeVisibilityBlock.push(() => {
          if (!realHidden()) {
            redirectHref = null;
            win.removeEventListener('beforeunload', onBeforeUnload);
          }
          else {
            neutralizeMetaRefresh();
          }
        });
      }

      if (typeof win.MutationObserver === 'function') {
        try {
          const mo = new win.MutationObserver(() => {
            if (isActive('redirect') && realHidden()) {
              neutralizeMetaRefresh();
            }
          });
          mo.observe(doc.documentElement || doc, { childList: true, subtree: true });
        }
        catch (e) {}
      }
    });
  }
}
