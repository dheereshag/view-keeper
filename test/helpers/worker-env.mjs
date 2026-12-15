import { initWorker } from '../../v3/worker/init.js';
import { delay } from './events.mjs';

export function createWorkerEnv(opts = {}) {
  const state = {
    prefs: { enabled: true, hosts: [], badge: true, reload: false, ...opts.prefs },
    sets: [],
    reloads: [],
    titles: [],
    badges: [],
    created: [],
    exec: [],
    netRules: [],
    registered: [],
    listeners: {}
  };
  const listen = name => ({ addListener(fn) { state.listeners[name] = fn; } });
  const chrome = {
    i18n: { getMessage: key => key },
    storage: {
      local: {
        get(defaults, cb) {
          cb({ ...defaults, ...state.prefs });
        },
        set(p) {
          state.sets.push(JSON.parse(JSON.stringify(p)));
          Object.assign(state.prefs, p);
          return Promise.resolve();
        }
      },
      onChanged: listen('storage')
    },
    declarativeNetRequest: {
      updateDynamicRules: arg => {
        state.netRules.push(JSON.parse(JSON.stringify(arg)));
        return Promise.resolve();
      }
    },
    scripting: {
      unregisterContentScripts: () => Promise.resolve(),
      registerContentScripts: scripts => {
        state.registered.push(JSON.parse(JSON.stringify(scripts)));
        return Promise.resolve();
      },
      executeScript: opts.executeScript || (arg => {
        state.exec.push(arg);
        return Promise.resolve(opts.frames);
      })
    },
    action: {
      setBadgeText: opts.setBadgeText || (a => { state.badges.push(a.text); return Promise.resolve(); }),
      setBadgeBackgroundColor: () => Promise.resolve(),
      setTitle: a => { state.titles.push(a.title); return Promise.resolve(); },
      setIcon: () => Promise.resolve(),
      onClicked: listen('click')
    },
    tabs: {
      query: () => Promise.resolve([{ id: 1 }]),
      reload: id => { state.reloads.push(id); return Promise.resolve(); }
    },
    runtime: {
      onStartup: listen('startup'),
      onInstalled: { addListener(fn) { (state.listeners.installed ||= []).push(fn); } },
      onMessage: listen('message')
    },
    windows: {
      getCurrent: opts.getCurrent || (() => Promise.resolve({ left: 0, top: 0, width: 1000, height: 800 })),
      create: arg => { state.created.push(arg); return Promise.resolve(); }
    },
    ...opts.chrome
  };

  const api = initWorker(chrome);
  return { api, state, chrome };
}

export const activateWorker = async prefs => {
  const { api, state } = createWorkerEnv({ prefs });
  api.activate();
  await delay();
  return state;
};
