/* Tests:
  http://www2.stat.duke.edu/~cc248/jsphylosvg/js/yui/tests/event/tests/manual/window-focus-test.html
  https://page-visibility.vercel.app/
  https://codepen.io/calebnance/full/nXPaKN
  https://cdpn.io/tobiasdev/fullpage/oGewQR?anon=true&view=
  https://oncode-frontend.github.io/tab_detector/
*/

{
  const DEFAULTS = {
    enabled: true,
    blur: true,
    focus: true,
    redirect: true,
    mouseleave: true,
    mouseout: true,
    visibility: true,
    pointercapture: true,
    fullscreen: false,
    aggressive: true,
    lifecycle: true,
    wakelock: true,
    pip: true,
    policies: null
  };

  const PREF_KEYS = [
    'blur',
    'focus',
    'redirect',
    'mouseleave',
    'mouseout',
    'visibility',
    'pointercapture',
    'fullscreen',
    'aggressive',
    'lifecycle',
    'wakelock',
    'pip'
  ];

  const notifyIcon = () => {
    if (window.top === window) {
      chrome.runtime.sendMessage({
        method: 'set-icon',
        hostname: location.hostname
      }).catch(() => {});
    }
  };

  if (self.PROTECTED) {
    self.__lwysUpdate?.();
    notifyIcon();
  }
  else {
    self.PROTECTED = true;

    const nonce = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);

    const channel = new MessageChannel();
    const port = channel.port1;
    port.start?.();

    window.postMessage({
      __lwysCtv: true,
      nonce
    }, '*', [channel.port2]);

    const update = () => chrome.storage.local.get(DEFAULTS, raw => {
      let hostname = location.hostname;
      try {
        hostname = parent.location.hostname;
      }
      catch (e) {}

      const policies = (raw.policies && typeof raw.policies === 'object' && !Array.isArray(raw.policies))
        ? raw.policies
        : {};
      const policy = Array.isArray(policies[hostname]) ? policies[hostname] : [];

      const prefs = {
        enabled: Boolean(raw.enabled)
      };
      for (const key of PREF_KEYS) {
        prefs[key] = policy.includes(key) ? false : Boolean(raw[key]);
      }

      port.postMessage({
        type: 'prefs',
        prefs
      });
    });

    self.__lwysUpdate = update;
    update();
    chrome.storage.onChanged.addListener(update);
    notifyIcon();
  }
}
