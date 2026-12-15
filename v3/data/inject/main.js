{
  const REG = Symbol.for('__lwys_ctv_reg__');
  const reg = globalThis[REG];
  delete globalThis[REG];

  if (reg) {
    const { INSTALLED, patchers, core, frameMode } = reg;
    const prefs = { ...core.DEFAULT_PREFS };
    /* a third-party iframe stays inactive until isolated.js confirms that its top site is enabled */
    if (frameMode) {
      prefs.enabled = false;
    }

    const isActive = (key = null) => prefs.enabled && (key === null || Boolean(prefs[key]));

    const block = e => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };

    const patchedRealms = new WeakSet();
    const prefsCallbacks = new Set();
    let prefsReady = false; // false until isolated.js has delivered the stored prefs

    const onPrefsUpdate = () => {
      for (const cb of prefsCallbacks) {
        try {
          cb();
        }
        catch (e) {}
      }
    };

    core.attachHandshake({
      win: window,
      prefs,
      block,
      onReady: () => {
        prefsReady = true;
        onPrefsUpdate();
      }
    });

    const patchRealm = win => {
      if (!win || patchedRealms.has(win)) {
        return;
      }
      let doc;
      let Doc;
      try {
        doc = win.document;
        Doc = win.Document;
        if (!doc || !Doc || !Doc.prototype) {
          return;
        }
      }
      catch (e) {
        return;
      }
      patchedRealms.add(win);

      const stealth = core.createStealth(win, isActive);
      const helpers = core.createRealmHelpers({
        win,
        doc,
        Doc,
        registerNative: stealth.registerNative
      });

      const ctx = {
        win,
        doc,
        Doc,
        INSTALLED,
        frameMode: Boolean(frameMode),
        isActive,
        prefsReady: () => prefsReady,
        block,
        prefsCallbacks,
        nativeSetTimeout: win.setTimeout, // captured before worker-timers.js or the page replace it
        beforeVisibilityBlock: [],
        patchRealm,
        ...stealth,
        ...helpers
      };

      for (const patcher of patchers) {
        patcher(ctx);
      }
    };

    patchRealm(window);
  }
}
