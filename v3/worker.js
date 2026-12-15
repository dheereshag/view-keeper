const log = (...args) => chrome.storage.local.get({
  log: false
}, prefs => prefs.log && console.log(...args));

const i18n = (...args) => chrome.i18n.getMessage(...args) || '';

const COLORS = {
  on: [27, 94, 32, 255],
  off: [176, 24, 24, 255]
};

/* the tab may close at any moment; tab-scoped calls must not leave unhandled rejections */
const ignore = () => {};

const paint = (tabId, text, color, title) => {
  chrome.action.setBadgeText({tabId, text}).catch(ignore);
  if (color) {
    chrome.action.setBadgeBackgroundColor({
      tabId,
      color
    }).catch(ignore);
  }
  if (title) {
    chrome.action.setTitle({tabId, title}).catch(ignore);
  }
};

const reload = tabId => chrome.tabs.reload(tabId).catch(ignore);

const urlHost = url => {
  try {
    return new URL(url).hostname;
  }
  catch (e) {
    return '';
  }
};

const notify = async (tabId, title, symbol = '!') => {
  tabId = tabId || (await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true
  }))[0]?.id;
  if (tabId) {
    paint(tabId, symbol, COLORS.off, title);
  }
};

/* click-time only: shows the confirm dialog in the page and, on accept, asks
   the page to send the reload message back to the worker */
const askReload = (tabId, key, method) => chrome.scripting.executeScript({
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
}).catch(e => console.log('[View Keeper]', 'Cannot prompt the page', e));

const validate = async hosts => {
  if (hosts.length === 0) {
    return '';
  }

  const id = 'test-' + crypto.randomUUID();
  let message = '';
  try {
    await chrome.scripting.registerContentScripts([{
      'matches': hosts.map(h => '*://' + h + '/*'),
      'allFrames': true,
      'matchOriginAsFallback': true,
      'runAt': 'document_start',
      id,
      'js': ['data/inject/test.js']
    }]);
  }
  catch (e) {
    message = e.message;
  }
  try {
    await chrome.scripting.unregisterContentScripts({
      ids: [id]
    });
  }
  catch (e) {}

  return message;
};

/* wildcard-aware list membership: matches exact hosts, '*', and '*.' patterns
   the same way match patterns do ('*.example.com' covers example.com and
   any-depth subdomains like www.example.com, a.b.example.com) */
const matchesHost = (hostname, entry) => {
  hostname = hostname.toLowerCase();
  entry = entry.toLowerCase();
  if (entry === '*') {
    return true;
  }
  if (entry === hostname) {
    return true;
  }
  if (entry.startsWith('*.')) {
    const domain = entry.slice(2);
    return hostname === domain || hostname.endsWith('.' + domain);
  }
  return false;
};

const MAIN_SCRIPTS = [
  'data/inject/main/guard.js',
  'data/inject/main/visibility.js',
  'data/inject/main/focus.js',
  'data/inject/main/mouse.js',
  'data/inject/main/lifecycle.js',
  'data/inject/main/idle.js',
  'data/inject/main/fullscreen.js',
  'data/inject/main/media.js',
  'data/inject/main/worker-timers.js',
  'data/inject/main/timers.js',
  'data/inject/main/events.js',
  'data/inject/main.js'
];
const FRAME_MAIN_SCRIPTS = ['data/inject/frame.js', ...MAIN_SCRIPTS];
const FRAME_ISOLATED_SCRIPTS = ['data/inject/frame-isolated.js', 'data/inject/isolated.js'];

const injectScripts = async (tabId, target, mainFiles, isolatedFiles) => {
  await chrome.scripting.executeScript({
    target: {tabId, ...target},
    files: mainFiles,
    world: 'MAIN',
    injectImmediately: true
  });
  await chrome.scripting.executeScript({
    target: {tabId, ...target},
    files: isolatedFiles,
    world: 'ISOLATED',
    injectImmediately: true
  });
};

/* inject the registered scripts into the already-open document (no reload needed);
   only runs in response to a user click. MAIN must run first: it listens for the
   handshake that isolated.js posts as soon as it runs */
const applyNow = async (tabId, {frames, iframes = true, hosts = []} = {}) => {
  if (!Array.isArray(frames) || !frames.length || hosts.includes('*')) {
    await injectScripts(tabId, {allFrames: true}, MAIN_SCRIPTS, ['data/inject/isolated.js']);
    return;
  }
  const directFrameIds = [];
  const thirdPartyFrameIds = [];
  for (const frame of frames) {
    const id = frame?.frameId;
    if (typeof id !== 'number') {
      continue;
    }
    const hostname = frame.result?.hostname || '';
    if (id === 0 || (hostname && hosts.some(h => matchesHost(hostname, h)))) {
      directFrameIds.push(id);
    }
    else {
      thirdPartyFrameIds.push(id);
    }
  }
  if (directFrameIds.length) {
    await injectScripts(tabId, {frameIds: directFrameIds}, MAIN_SCRIPTS, ['data/inject/isolated.js']);
  }
  if (iframes && thirdPartyFrameIds.length) {
    await injectScripts(tabId, {frameIds: thirdPartyFrameIds}, FRAME_MAIN_SCRIPTS, FRAME_ISOLATED_SCRIPTS);
  }
};

/* fetch/XHR, sendBeacon/ping, WebSocket and WebTransport requests from an enabled
   website to another site ('thirdParty' = a different registrable domain) */
const NETWORK_RULE_ID = 1;
const dnrDomain = h => {
  const bare = String(h).trim().toLowerCase().replace(/^\*\./, '');
  return /^[a-z0-9.-]+$/.test(bare) && !bare.startsWith('.') && !bare.endsWith('.') && !bare.includes('..')
    ? bare
    : '';
};
const networkRules = prefs => {
  if (!prefs.enabled || !prefs.network || !prefs.hosts.length) {
    return [];
  }
  const policies = (prefs.policies && typeof prefs.policies === 'object' && !Array.isArray(prefs.policies))
    ? prefs.policies
    : {};
  if (Array.isArray(policies['*']) && policies['*'].includes('network')) {
    return [];
  }
  const excluded = Object.keys(policies)
    .filter(h => Array.isArray(policies[h]) && policies[h].includes('network'))
    .map(dnrDomain)
    .filter((h, i, l) => h && l.indexOf(h) === i);
  const condition = {
    domainType: 'thirdParty',
    resourceTypes: ['xmlhttprequest', 'ping', 'websocket', 'webtransport']
  };
  // initiatorDomains also covers subdomains, so '*.example.com' becomes 'example.com'
  if (!prefs.hosts.includes('*')) {
    const initiators = prefs.hosts.map(dnrDomain).filter((h, i, l) => h && l.indexOf(h) === i);
    if (!initiators.length) {
      return [];
    }
    condition.initiatorDomains = initiators;
  }
  if (excluded.length) {
    condition.excludedInitiatorDomains = excluded;
  }
  return [{
    id: NETWORK_RULE_ID,
    priority: 1,
    action: {type: 'block'},
    condition
  }];
};

/* enable or disable */
const activate = () => {
  if (activate.busy) {
    activate.dirty = true;
    return;
  }
  activate.busy = true;
  activate.dirty = false;

  chrome.storage.local.get({
    enabled: true,
    hosts: [],
    network: false,
    iframes: true,
    policies: {}
  }, async prefs => {
    try {
      await chrome.scripting.unregisterContentScripts();

      if (prefs.enabled && prefs.hosts.length) {
        const props = {
          'allFrames': true,
          'matchOriginAsFallback': true,
          'runAt': 'document_start'
        };
        if (prefs.hosts.includes('*')) {
          props['matches'] = ['*://*/*'];
        }
        else {
          props['matches'] = prefs.hosts.map(h => '*://' + h + '/*');
        }

        const scripts = [{
          ...props,
          'id': 'main',
          'js': MAIN_SCRIPTS,
          'world': 'MAIN'
        }, {
          ...props,
          'id': 'isolated',
          'js': ['data/inject/isolated.js'],
          'world': 'ISOLATED'
        }];
        // third-party iframes of enabled websites; with '*' every frame is covered already
        if (prefs.iframes && !prefs.hosts.includes('*')) {
          const frames = {
            ...props,
            'matches': ['*://*/*'],
            'excludeMatches': props['matches']
          };
          scripts.push({
            ...frames,
            'id': 'frames',
            'js': FRAME_MAIN_SCRIPTS,
            'world': 'MAIN'
          }, {
            ...frames,
            'id': 'frames-isolated',
            'js': FRAME_ISOLATED_SCRIPTS,
            'world': 'ISOLATED'
          });
        }
        await chrome.scripting.registerContentScripts(scripts);
      }
    }
    catch (e) {
      notify(undefined, 'Blocker Registration Failed: ' + e.message);
      console.error('Blocker Registration Failed', e);
    }
    try {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [NETWORK_RULE_ID],
        addRules: networkRules(prefs)
      });
    }
    catch (e) {
      await chrome.declarativeNetRequest.updateDynamicRules({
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
chrome.runtime.onStartup.addListener(activate);
chrome.runtime.onInstalled.addListener(activate);
chrome.storage.onChanged.addListener(ps => {
  if (ps.enabled || ps.hosts || ps.network || ps.iframes || ps.policies) {
    activate();
  }
});
activate.actions = [];

/* action */
chrome.action.onClicked.addListener(tab => chrome.storage.local.get({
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
  const frames = await chrome.scripting.executeScript({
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
      await chrome.storage.local.set({hosts});
      // queued only now, so an activate() already in flight cannot reload before the new registration
      activate.actions.push(() => reload(tab.id));
      // onChanged does not fire when hosts are unchanged; activate() drains activate.actions
      activate();
      return;
    }

    await chrome.storage.local.set({hosts}); // triggers activate();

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

/* messaging */
chrome.runtime.onMessage.addListener((request, sender, response) => {
  if (request.method === 'set-icon') {
    if (sender.tab?.id) {
      chrome.action.setIcon({
        tabId: sender.tab.id,
        path: {
          '16': '/data/icons/16.png',
          '32': '/data/icons/32.png',
          '48': '/data/icons/48.png'
        }
      }).catch(ignore);
      const hostname = request.hostname || urlHost(sender.url) || '';
      if (hostname) {
        chrome.storage.local.get({badge: true}, ({badge}) => paint(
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
        chrome.storage.local.get({badge: true}, ({badge}) => paint(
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

/* operation mode (for old users) */
const mode = ({reason}) => {
  // do not offer mode selection to the new users
  if (reason !== 'update') {
    chrome.storage.local.set({
      'mode-displayed': true
    });
    return;
  }

  chrome.storage.local.get({
    'mode-displayed': false,
    'hosts': []
  }, async prefs => {
    if (prefs['mode-displayed']) {
      return;
    }
    chrome.storage.local.set({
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
    const win = await chrome.windows.getCurrent().catch(() => null);
    if (win && [win.left, win.top, win.width, win.height].every(Number.isFinite)) {
      props.left = win.left + Math.round((win.width - width) / 2);
      props.top = win.top + Math.round((win.height - height) / 2);
    }
    chrome.windows.create(props).catch(e => console.error('[View Keeper]', 'Cannot open the guide', e));
  });
};
chrome.runtime.onInstalled.addListener(mode);
