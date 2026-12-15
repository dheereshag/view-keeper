export const MAIN_SCRIPTS = [
  'data/inject/main/core/guard.js',
  'data/inject/main/core/stealth.js',
  'data/inject/main/core/realm-helpers.js',
  'data/inject/main/core/handshake.js',
  'data/inject/main/visibility/properties.js',
  'data/inject/main/visibility/performance.js',
  'data/inject/main/visibility/window-geometry.js',
  'data/inject/main/input/focus.js',
  'data/inject/main/input/mouse.js',
  'data/inject/main/input/clipboard.js',
  'data/inject/main/lifecycle/page.js',
  'data/inject/main/input/idle.js',
  'data/inject/main/fullscreen/document.js',
  'data/inject/main/fullscreen/environment.js',
  'data/inject/main/media/pip.js',
  'data/inject/main/media/wakelock.js',
  'data/inject/main/media/audio-xr.js',
  'data/inject/main/timers/worker-setup.js',
  'data/inject/main/timers/worker-timers.js',
  'data/inject/main/timers/raf.js',
  'data/inject/main/timers/callbacks.js',
  'data/inject/main/events/listeners.js',
  'data/inject/main/events/realms.js',
  'data/inject/main.js'
];

export const FRAME_MAIN_SCRIPTS = ['data/inject/frame.js', ...MAIN_SCRIPTS];
export const FRAME_ISOLATED_SCRIPTS = ['data/inject/frame-isolated.js', 'data/inject/isolated.js'];

export const buildContentScripts = prefs => {
  const props = {
    'allFrames': true,
    'matchOriginAsFallback': true,
    'runAt': 'document_start',
    'matches': prefs.hosts.includes('*') ? ['*://*/*'] : prefs.hosts.map(h => '*://' + h + '/*')
  };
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
  return scripts;
};

export const createValidator = chromeApi => async hosts => {
  if (hosts.length === 0) {
    return '';
  }

  const id = 'test-' + crypto.randomUUID();
  let message = '';
  try {
    await chromeApi.scripting.registerContentScripts([{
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
    await chromeApi.scripting.unregisterContentScripts({
      ids: [id]
    });
  }
  catch (e) {}

  return message;
};
