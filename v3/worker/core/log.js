export const COLORS = {
  on: [27, 94, 32, 255],
  off: [176, 24, 24, 255]
};

/* the tab may close at any moment; tab-scoped calls must not leave unhandled rejections */
export const ignore = () => {};

export const createLogger = chromeApi => (...args) => chromeApi.storage.local.get({
  log: false
}, prefs => prefs.log && console.log(...args));

export const createI18n = chromeApi => (...args) => chromeApi.i18n.getMessage(...args) || '';
