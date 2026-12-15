export const registerMessageHandler = (chromeApi, {
  log,
  i18n,
  COLORS,
  paint,
  reload,
  urlHost,
  validate,
  ignore
}) => {
  chromeApi.runtime.onMessage.addListener((request, sender, response) => {
    if (request.method === 'set-icon') {
      if (sender.tab?.id) {
        Promise.resolve(chromeApi.action.setIcon({
          tabId: sender.tab.id,
          path: {
            '16': '/data/icons/16.png',
            '32': '/data/icons/32.png',
            '48': '/data/icons/48.png'
          }
        })).catch(ignore);
        const hostname = request.hostname || urlHost(sender.url) || '';
        if (hostname) {
          chromeApi.storage.local.get({badge: true}, ({badge}) => paint(
            sender.tab.id,
            badge ? 'ON' : '',
            COLORS.on,
            i18n('action_title_enabled', hostname)
          ));
        }
      }
    }
    else if (request.method === 'reload-required' || request.method === 'reload-recommended') {
      log('reload request from', sender.tab);
      if (sender.tab?.id) {
        if (request.method === 'reload-required') {
          /* paint the post-reload state before starting the reload */
          chromeApi.storage.local.get({badge: true}, ({badge}) => paint(
            sender.tab.id,
            badge ? 'OFF' : '',
            COLORS.off,
            i18n('action_title_disabled', request.hostname || urlHost(sender.url) || '')
          ));
        }
        reload(sender.tab.id);
      }
    }
    else if (request.method === 'validate') {
      validate(request.hosts).then(message => response(message));
      return true;
    }
  });
};
