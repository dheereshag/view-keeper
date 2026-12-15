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
    timers: false,
    clipboard: false,
    network: false,
    iframes: true,
    policies: null,
    hosts: []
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
    'pip',
    'timers',
    'clipboard',
    'network',
    'iframes'
  ];

  /* set by frame-isolated.js: this frame was reached through the 'frames' registration */
  const frameMode = self.FRAME_MODE === true;
  delete self.FRAME_MODE;

  /* same rules as matchesHost() in worker.js */
  const matchesHost = (hostname, entry) => {
    hostname = hostname.toLowerCase();
    entry = String(entry).toLowerCase();
    if (entry === '*' || entry === hostname) {
      return true;
    }
    if (entry.startsWith('*.')) {
      const domain = entry.slice(2);
      return hostname === domain || hostname.endsWith('.' + domain);
    }
    return false;
  };

  /* collect every matching policy (exact, case-insensitive, or *.domain wildcard) */
  const policyFor = (policies, hostname) => {
    const matched = new Set();
    if (!hostname) {
      return matched;
    }
    for (const [pattern, list] of Object.entries(policies)) {
      if (Array.isArray(list) && matchesHost(hostname, pattern)) {
        for (const key of list) {
          matched.add(key);
        }
      }
    }
    return matched;
  };

  /* the hostname of the top document, read from the frame's ancestor chain */
  const topHostname = () => {
    const origins = location.ancestorOrigins;
    if (!origins || !origins.length) {
      return '';
    }
    try {
      return new URL(origins[origins.length - 1]).hostname;
    }
    catch (e) {
      return '';
    }
  };

  const notifyIcon = () => {
    if (window.top === window) {
      chrome.runtime.sendMessage({
        method: 'set-icon',
        hostname: location.hostname
      }).catch(() => {});
    }
  };

  /* the 'frames' registration also matches every top document; only iframes need it */
  if (frameMode && window.top === window) {
    // nothing to protect
  }
  else if (self.PROTECTED) {
    self.__lwysUpdate?.();
    notifyIcon();
  }
  else {
    self.PROTECTED = true;

    const channel = new MessageChannel();
    const port = channel.port1;
    port.start?.();

    /* the transferred port is the private channel; main.js accepts only the first handshake */
    window.postMessage({
      __lwysCtv: true
    }, '*', [channel.port2]);

    const update = () => chrome.storage.local.get(DEFAULTS, raw => {
      let hostname = location.hostname;
      if (frameMode) {
        hostname = topHostname();
      }
      else {
        try {
          hostname = parent.location.hostname;
        }
        catch (e) {}
        if (!hostname) {
          hostname = topHostname();
        }
      }

      const policies = (raw.policies && typeof raw.policies === 'object' && !Array.isArray(raw.policies))
        ? raw.policies
        : {};
      const policy = policyFor(policies, hostname);

      const prefs = {
        enabled: Boolean(raw.enabled)
      };
      for (const key of PREF_KEYS) {
        prefs[key] = policy.has(key) ? false : Boolean(raw[key]);
      }
      /* a third-party iframe is protected only while its top site is on the list */
      if (frameMode) {
        const hosts = Array.isArray(raw.hosts) ? raw.hosts : [];
        prefs.enabled = prefs.enabled && prefs.iframes && hostname !== '' && hosts.some(h => matchesHost(hostname, h));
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
