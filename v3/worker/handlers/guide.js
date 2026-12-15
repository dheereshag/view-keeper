/* operation mode (for old users) */
export const registerGuideHandler = chromeApi => {
  const mode = ({reason}) => {
    // do not offer mode selection to the new users
    if (reason !== 'update') {
      chromeApi.storage.local.set({
        'mode-displayed': true
      });
      return;
    }

    chromeApi.storage.local.get({
      'mode-displayed': false,
      'hosts': []
    }, async prefs => {
      if (prefs['mode-displayed']) {
        return;
      }
      chromeApi.storage.local.set({
        'mode-displayed': true
      });
      // user already know how to deal with the change
      if (prefs.hosts.length) {
        return;
      }

      const width = 600;
      const height = 300;
      const props = {
        url: '/data/guide/index.html',
        width,
        height,
        type: 'popup'
      };
      // there may be no window (e.g. an update applied in the background); then let Chrome place it
      const win = await chromeApi.windows.getCurrent().catch(() => null);
      if (win && [win.left, win.top, win.width, win.height].every(Number.isFinite)) {
        props.left = win.left + Math.round((win.width - width) / 2);
        props.top = win.top + Math.round((win.height - height) / 2);
      }
      chromeApi.windows.create(props).catch(e => console.error('[View Keeper]', 'Cannot open the guide', e));
    });
  };

  chromeApi.runtime.onInstalled.addListener(mode);
};
