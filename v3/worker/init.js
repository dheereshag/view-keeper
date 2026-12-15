import { COLORS, ignore, createLogger, createI18n } from './core/log.js';
import { createUI } from './core/ui.js';
import { urlHost, matchesHost } from './core/hosts.js';
import { NETWORK_RULE_ID, networkRules } from './rules/network.js';
import {
  MAIN_SCRIPTS,
  FRAME_MAIN_SCRIPTS,
  FRAME_ISOLATED_SCRIPTS,
  buildContentScripts,
  createValidator
} from './rules/scripts.js';
import { createActivator } from './rules/activate.js';
import { createApplyNow } from './inject/apply.js';
import { registerActionHandler } from './handlers/action.js';
import { registerMessageHandler } from './handlers/message.js';
import { registerGuideHandler } from './handlers/guide.js';

export const initWorker = chromeApi => {
  const log = createLogger(chromeApi);
  const i18n = createI18n(chromeApi);
  const { paint, reload, notify, askReload } = createUI(chromeApi, { COLORS, ignore });
  const validate = createValidator(chromeApi);
  const applyNow = createApplyNow(chromeApi, {
    MAIN_SCRIPTS,
    FRAME_MAIN_SCRIPTS,
    FRAME_ISOLATED_SCRIPTS
  });
  const activate = createActivator(chromeApi, {
    notify,
    buildContentScripts,
    networkRules,
    NETWORK_RULE_ID,
    ignore
  });

  chromeApi.runtime.onStartup.addListener(activate);
  chromeApi.runtime.onInstalled.addListener(activate);
  chromeApi.storage.onChanged.addListener(ps => {
    if (ps.enabled || ps.hosts || ps.network || ps.iframes || ps.policies) {
      activate();
    }
  });

  registerActionHandler(chromeApi, {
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
  });
  registerMessageHandler(chromeApi, {
    log,
    i18n,
    COLORS,
    paint,
    reload,
    urlHost,
    validate,
    ignore
  });
  registerGuideHandler(chromeApi);

  return {
    activate,
    applyNow,
    validate,
    paint,
    reload,
    notify,
    MAIN_SCRIPTS,
    FRAME_MAIN_SCRIPTS,
    FRAME_ISOLATED_SCRIPTS
  };
};
