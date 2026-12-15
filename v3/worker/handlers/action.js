export const registerActionHandler = (chromeApi, {
  i18n,
  COLORS,
  paint,
  reload,
  notify,
  askReload,
  urlHost,
  matchesHost,
  validate,
  activate,
  applyNow
}) => {
  chromeApi.action.onClicked.addListener(tab => chromeApi.storage.local.get({
    hosts: [],
    enabled: true,
    badge: true,
    reload: false,
    iframes: true
  }, async prefs => {
    if (!tab.url?.startsWith('http')) {
      return notify(tab.id, i18n('action_title_unknown'));
    }

    const {enabled, badge, reload: legacy, iframes} = prefs;
    let hosts = prefs.hosts.slice();

    let inspected = true;
    const frames = await chromeApi.scripting.executeScript({
      target: {
        tabId: tab.id,
        allFrames: true
      },
      world: 'ISOLATED',
      func: () => ({
        hostname: location.hostname,
        /* one marker on the ISOLATED world's global object; set by the
           registered content script of this same extension in the same frame */
        protected: self.PROTECTED === true
      }),
      injectImmediately: true
    }).catch(() => {
      inspected = false;
      return [{
        result: {
          hostname: urlHost(tab.url),
          protected: false
        },
        frameId: 0
      }];
    });

    const results = frames || [];
    const topEntry = results.find(o => o.frameId === 0) || results[0] || {};
    const top = topEntry.result?.hostname;
    if (!top) {
      return notify(tab.id, i18n('action_title_unknown'));
    }
    const topProtected = topEntry.result?.protected === true;

    // removing from the list; both a listed host (covered) and a protected page
    // (the list entry might be a wildcard like *.example.com, or the doc is an
    // old session-restored tab) count as "on"
    if (topProtected || hosts.some(h => matchesHost(top, h))) {
      // '*' cannot exclude a single site; removing it would disable every site
      if (hosts.includes('*')) {
        const title = i18n(enabled ? 'action_title_enabled' : 'action_title_disabled', top) + '\n' + i18n('title_star_note');
        if (!enabled) {
          return paint(tab.id, badge ? 'OFF' : '', COLORS.off, title);
        }
        if (!topProtected) { // e.g. '*' was added on the options page after this tab loaded
          try {
            await applyNow(tab.id, inspected ? {frames: results, iframes, hosts} : undefined);
          }
          catch (e) {
            console.error('[View Keeper]', 'Immediate injection failed; reloading the tab', e);
            reload(tab.id);
          }
        }
        return paint(tab.id, badge ? 'ON' : '', COLORS.on, title);
      }
      hosts = hosts.filter(h => !matchesHost(top, h));
    }
    // adding to the list; skip if already covered by an existing entry
    else if (!hosts.some(h => matchesHost(top, h))) {
      hosts.push(top);
    }

    const active = enabled && hosts.some(h => matchesHost(top, h));
    let title = i18n(active ? 'action_title_enabled' : 'action_title_disabled', top);
    if (hosts.includes('*')) {
      title += '\n' + i18n('title_star_note');
    }

    validate(hosts).then(async error => {
      if (error) {
        return notify(tab.id, error);
      }

      if (legacy) { // previous behavior; reload destroys the unsaved state
        await chromeApi.storage.local.set({hosts});
        // queued only now, so an activate() already in flight cannot reload before the new registration
        activate.actions.push(() => reload(tab.id));
        // onChanged does not fire when hosts are unchanged; activate() drains activate.actions
        activate();
        return;
      }

      await chromeApi.storage.local.set({hosts}); // triggers activate();

      if (active) {
        try {
          await applyNow(tab.id, inspected ? {frames: results, iframes, hosts} : undefined);
        }
        catch (e) {
          console.error('[View Keeper]', 'Immediate injection failed; reloading the tab', e);
          paint(tab.id, badge ? 'ON' : '', COLORS.on, title);
          reload(tab.id);
          return;
        }
        /* the script is running now; it has already reported its ON state */
        paint(tab.id, badge ? 'R' : '', COLORS.on, title + '\n' + i18n('action_title_reload_recommended'));
        askReload(tab.id, 'prompt_reload_recommended', 'reload-recommended');
      }
      else { // the host is removed; the open page keeps its protection until it is reloaded
        if (topProtected) {
          paint(tab.id, badge ? 'R' : '', COLORS.off, title + '\n' + i18n('action_title_reload_required'));
          askReload(tab.id, 'prompt_reload_required', 'reload-required');
        }
        else {
          paint(tab.id, badge ? 'OFF' : '', COLORS.off, title);
        }
      }
    });
  }));
};
