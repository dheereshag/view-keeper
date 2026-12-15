export const createActivator = (chromeApi, {
  notify,
  buildContentScripts,
  networkRules,
  NETWORK_RULE_ID,
  ignore
}) => {
  const activate = () => {
    if (activate.busy) {
      activate.dirty = true;
      return;
    }
    activate.busy = true;
    activate.dirty = false;

    chromeApi.storage.local.get({
      enabled: true,
      hosts: [],
      network: false,
      iframes: true,
      policies: {}
    }, async prefs => {
      try {
        await chromeApi.scripting.unregisterContentScripts();
        if (prefs.enabled && prefs.hosts.length) {
          await chromeApi.scripting.registerContentScripts(buildContentScripts(prefs));
        }
      }
      catch (e) {
        notify(undefined, 'Blocker Registration Failed: ' + e.message);
        console.error('Blocker Registration Failed', e);
      }
      try {
        await chromeApi.declarativeNetRequest.updateDynamicRules({
          removeRuleIds: [NETWORK_RULE_ID],
          addRules: networkRules(prefs)
        });
      }
      catch (e) {
        await chromeApi.declarativeNetRequest.updateDynamicRules({
          removeRuleIds: [NETWORK_RULE_ID],
          addRules: []
        }).catch(ignore);
        console.error('Network Rule Registration Failed', e);
      }
      activate.busy = false;
      if (activate.dirty) {
        activate();
        return;
      }
      for (const c of activate.actions) {
        c();
      }
      activate.actions.length = 0;
    });
  };
  activate.actions = [];
  return activate;
};
