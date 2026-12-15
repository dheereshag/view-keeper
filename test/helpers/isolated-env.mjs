import vm from 'node:vm';
import { readV3, UnrefMessageChannel } from './events.mjs';
import { createMainEnv } from './main-env.mjs';

export const ISOLATED_SRC = readV3('data/inject/isolated.js');

export const frameEnv = ({ isTop }) => createMainEnv({
  setupContext(context) {
    if (!isTop) {
      context.top = {};
    }
    vm.runInContext('globalThis[Symbol.for("__lwys_ctv_frame__")] = true', context);
  }
});

/* runs isolated.js in frame mode against a main-world env; returns what it did */
export const runFrameIsolated = ({ context, isTop, ancestors, prefs }) => {
  const sent = [];
  let posted = 0;
  const win = context ? context.window : { postMessage() {} };
  const isoCtx = {
    self: null,
    window: {
      postMessage(...args) {
        posted++;
        return win.postMessage(...args);
      }
    },
    location: { hostname: 'widget.com', ancestorOrigins: ancestors },
    parent: {},
    MessageChannel: UnrefMessageChannel,
    URL,
    crypto: globalThis.crypto,
    chrome: {
      storage: {
        local: { get(defaults, cb) { cb({ ...defaults, ...prefs }); } },
        onChanged: { addListener() {} }
      },
      runtime: {
        sendMessage(msg) {
          sent.push(msg);
          return Promise.resolve();
        }
      }
    }
  };
  isoCtx.self = isoCtx;
  isoCtx.window.top = isTop ? isoCtx.window : {};
  isoCtx.FRAME_MODE = true;
  vm.createContext(isoCtx);
  vm.runInContext(ISOLATED_SRC, isoCtx, { filename: 'v3/data/inject/isolated.js' });
  return { sent, posted: () => posted, isoCtx };
};
