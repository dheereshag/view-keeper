import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '../..');

export const readV3 = rel => fs.readFileSync(path.join(ROOT, 'v3', rel), 'utf8');

const openChannels = [];
export class UnrefMessageChannel extends MessageChannel {
  constructor() {
    super();
    openChannels.push(this);
  }
}

export const closeOpenChannels = () => {
  while (openChannels.length) {
    const ch = openChannels.pop();
    ch.port1.close();
    ch.port2.close();
  }
};

export const delay = (ms = 20) => new Promise(r => setTimeout(r, ms));
export const lastOf = list => list[list.length - 1];

export function makeEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      if (!listeners.has(type)) {
        listeners.set(type, []);
      }
      listeners.get(type).push({ fn, capture });
    },
    removeEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts && opts.capture);
      const list = listeners.get(type);
      if (!list) {
        return;
      }
      const idx = list.findIndex(item => item.fn === fn && item.capture === capture);
      if (idx !== -1) {
        list.splice(idx, 1);
      }
    },
    dispatchEvent(event) {
      const list = (listeners.get(event.type) || []).slice();
      for (const { fn } of list) {
        if (event._stopImmediate) {
          break;
        }
        fn.call(this, event);
      }
      return !event.defaultPrevented;
    },
    _listenerCount(type) {
      return (listeners.get(type) || []).length;
    }
  };
}

export function makeEvent(type, extra = {}) {
  return {
    type,
    cancelable: true,
    defaultPrevented: false,
    _stopPropagation: false,
    _stopImmediate: false,
    preventDefault() {
      if (this.cancelable) {
        this.defaultPrevented = true;
      }
    },
    stopPropagation() {
      this._stopPropagation = true;
    },
    stopImmediatePropagation() {
      this._stopImmediate = true;
    },
    ...extra
  };
}
