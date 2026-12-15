import { matchesHost } from '../core/hosts.js';

/* inject the registered scripts into the already-open document (no reload needed);
   only runs in response to a user click. MAIN must run first: it listens for the
   handshake that isolated.js posts as soon as it runs */
export const createApplyNow = (chromeApi, {
  MAIN_SCRIPTS,
  FRAME_MAIN_SCRIPTS,
  FRAME_ISOLATED_SCRIPTS
}) => {
  const injectScripts = async (tabId, target, mainFiles, isolatedFiles) => {
    await chromeApi.scripting.executeScript({
      target: {tabId, ...target},
      files: mainFiles,
      world: 'MAIN',
      injectImmediately: true
    });
    await chromeApi.scripting.executeScript({
      target: {tabId, ...target},
      files: isolatedFiles,
      world: 'ISOLATED',
      injectImmediately: true
    });
  };

  return async (tabId, {frames, iframes = true, hosts = []} = {}) => {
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
};
