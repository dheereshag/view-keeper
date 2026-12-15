import vm from 'node:vm';
import { readV3, makeEventTarget, makeEvent, delay } from './events.mjs';

export const OPTIONS_SRC = readV3('data/options/index.js');

export function createOptionsEnv({ omit = [], validate = () => '' } = {}) {
  const elements = new Map();
  const makeEl = (id, props = {}) => {
    const et = makeEventTarget();
    const el = {
      id,
      checked: false,
      disabled: false,
      value: '',
      textContent: '',
      classList: { add() {}, remove() {} },
      dataset: {},
      hasAttribute: () => false,
      addEventListener: et.addEventListener.bind(et),
      dispatchEvent: et.dispatchEvent.bind(et),
      ...props
    };
    elements.set(id, el);
    return el;
  };
  const ids = [
    'aggressive', 'blur', 'focus', 'redirect', 'visibility', 'pointercapture',
    'fullscreen', 'lifecycle', 'wakelock', 'pip', 'timers', 'clipboard', 'network', 'iframes', 'mouseleave', 'mouseout',
    'log', 'badge', 'reload', 'all-sites', 'hosts', 'policies', 'toast', 'save',
    'redirect-container', 'reset', 'test', 'support', 'report'
  ];
  for (const id of ids) {
    if (!omit.includes(id)) {
      makeEl(id);
    }
  }
  const state = { saved: null, defaults: null };
  const docTarget = makeEventTarget();
  const ctx = {
    document: {
      getElementById: id => elements.get(id),
      querySelectorAll: () => [],
      addEventListener: docTarget.addEventListener.bind(docTarget)
    },
    window: {},
    chrome: {
      storage: {
        local: {
          get(defaults, cb) {
            state.defaults = defaults;
            cb(defaults);
          },
          set(prefs) {
            state.saved = JSON.parse(JSON.stringify(prefs));
            return Promise.resolve();
          }
        }
      },
      runtime: {
        sendMessage(msg) {
          return Promise.resolve(msg.method === 'validate' ? validate(msg.hosts) : undefined);
        },
        getManifest: () => ({})
      },
      tabs: { create() {} }
    },
    console: { error() {}, info() {}, log() {} },
    setTimeout,
    clearTimeout
  };
  vm.createContext(ctx);
  vm.runInContext(OPTIONS_SRC, ctx, { filename: 'v3/data/options/index.js' });
  const save = async () => {
    elements.get('save').dispatchEvent(makeEvent('click'));
    await delay();
  };
  return { el: id => elements.get(id), state, save };
}
