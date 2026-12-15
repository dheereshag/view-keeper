export const createUI = (chromeApi, { COLORS, ignore }) => {
  const paint = (tabId, text, color, title) => {
    Promise.resolve(chromeApi.action.setBadgeText({tabId, text})).catch(ignore);
    if (color) {
      Promise.resolve(chromeApi.action.setBadgeBackgroundColor({tabId, color})).catch(ignore);
    }
    if (title) {
      Promise.resolve(chromeApi.action.setTitle({tabId, title})).catch(ignore);
    }
  };

  const reload = tabId => Promise.resolve(chromeApi.tabs.reload(tabId)).catch(ignore);

  const notify = async (tabId, title, symbol = '!') => {
    tabId = tabId || (await chromeApi.tabs.query({
      active: true,
      lastFocusedWindow: true
    }))[0]?.id;
    if (tabId) {
      paint(tabId, symbol, COLORS.off, title);
    }
  };

  /* click-time only: shows the confirm dialog in the page and, on accept, asks
     the page to send the reload message back to the worker */
  const askReload = (tabId, key, method) => Promise.resolve(chromeApi.scripting.executeScript({
    target: {tabId},
    world: 'ISOLATED',
    injectImmediately: true,
    func: (key, method) => {
      if (window.confirm(chrome.i18n.getMessage(key) || '')) {
        chrome.runtime.sendMessage({
          method,
          hostname: location.hostname
        });
      }
    },
    args: [key, method]
  })).catch(e => console.log('[View Keeper]', 'Cannot prompt the page', e));

  return { paint, reload, notify, askReload };
};
