import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { makeEvent, makeEventTarget } from '../helpers/events.mjs';
import { ISOLATED_SRC } from '../helpers/isolated-env.mjs';
import { OPTIONS_SRC, createOptionsEnv } from '../helpers/options-env.mjs';

test('options/index.js: empty host list filtering and policies plain-object validation', async () => {
  const elements = new Map();
  const makeEl = (id, props = {}) => {
    const et = makeEventTarget();
    const el = {
      id,
      checked: false,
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

  for (const id of [
    'aggressive', 'blur', 'focus', 'redirect', 'visibility', 'pointercapture',
    'fullscreen', 'lifecycle', 'wakelock', 'pip', 'timers', 'clipboard', 'network', 'iframes', 'mouseleave', 'mouseout',
    'log', 'faqs', 'badge', 'reload', 'all-sites'
  ]) {
    makeEl(id, { checked: true });
  }
  const hostsEl = makeEl('hosts', { value: ' , example.com ,  , ' });
  const policiesEl = makeEl('policies', { value: '' });
  const toastEl = makeEl('toast');
  const saveEl = makeEl('save');
  makeEl('redirect-container');
  makeEl('reset');
  makeEl('support');
  makeEl('report');
  makeEl('test');

  const validateCalls = [];
  let savedPrefs = null;
  const docTarget = makeEventTarget();

  const optCtx = {
    document: {
      getElementById: id => elements.get(id),
      querySelectorAll: () => [],
      addEventListener: docTarget.addEventListener.bind(docTarget)
    },
    window: {},
    chrome: {
      storage: {
        local: {
          get(defaults, cb) { cb(defaults); },
          set(prefs) { savedPrefs = prefs; return Promise.resolve(); }
        }
      },
      runtime: {
        sendMessage(msg) {
          if (msg.method === 'validate') {
            validateCalls.push(msg.hosts);
            return Promise.resolve('');
          }
          return Promise.resolve();
        },
        getManifest: () => ({ homepage_url: 'https://example.com' })
      },
      tabs: { create() {} }
    },
    console: { error() {}, info() {}, log() {} },
    setTimeout,
    clearTimeout
  };
  vm.createContext(optCtx);
  vm.runInContext(OPTIONS_SRC, optCtx, { filename: 'v3/data/options/index.js' });

  for (const bad of ['[]', 'null', '123', '"str"']) {
    policiesEl.value = bad;
    savedPrefs = null;
    saveEl.dispatchEvent(makeEvent('click'));
    await new Promise(r => setTimeout(r, 10));
    assert.equal(toastEl.textContent, 'Policies Error: JSON must be a plain object');
    assert.equal(savedPrefs, null);
  }

  policiesEl.value = '{"docs.google.com":["blur"]}';
  hostsEl.value = ' , example.com ,  , ';
  validateCalls.length = 0;
  saveEl.dispatchEvent(makeEvent('click'));
  await new Promise(r => setTimeout(r, 10));

  assert.deepEqual(JSON.parse(JSON.stringify(validateCalls)), [['example.com'], ['example.com']]);
  assert.deepEqual(JSON.parse(JSON.stringify(savedPrefs.hosts)), ['example.com']);
  assert.deepEqual(JSON.parse(JSON.stringify(savedPrefs.policies)), { 'docs.google.com': ['blur'] });
  assert.equal(toastEl.textContent, 'Options saved');
});

test('options: loads without the removed Support/Report buttons', () => {
  assert.doesNotThrow(() => createOptionsEnv({ omit: ['support', 'report'] }));
});

test('options: hosts split on newlines/spaces, lowercased and deduped', async () => {
  const env = createOptionsEnv({ omit: ['support', 'report'] });
  env.el('hosts').value = 'Example.com\nexample.com,  b.com\n\n';
  await env.save();
  assert.deepEqual(env.state.saved.hosts, ['example.com', 'b.com']);
});

test('options: rejected hosts are reported in the saved message', async () => {
  const env = createOptionsEnv({
    omit: ['support', 'report'],
    validate: hosts => (hosts.includes('bad.com') ? 'Invalid host' : '')
  });
  env.el('hosts').value = 'good.com, bad.com';
  await env.save();
  assert.deepEqual(env.state.saved.hosts, ['good.com']);
  assert.match(env.el('toast').textContent, /saved/i);
  assert.match(env.el('toast').textContent, /bad\.com/);
});

test('options: policy values must be arrays of known keys', async () => {
  const env = createOptionsEnv({ omit: ['support', 'report'] });
  for (const bad of ['{"a.com":"blur"}', '{"a.com":["nope"]}', '{"a.com":[1]}']) {
    env.state.saved = null;
    env.el('policies').value = bad;
    await env.save();
    assert.equal(env.state.saved, null, `${bad} must not be saved`);
    assert.match(env.el('toast').textContent, /Policies Error/);
  }
  env.el('policies').value = '{"a.com":["blur","focus"]}';
  await env.save();
  assert.deepEqual(env.state.saved.policies, { 'a.com': ['blur', 'focus'] });
});

test('options: redirect checkbox is disabled when the Navigation API is missing', () => {
  const env = createOptionsEnv({ omit: ['support', 'report'] });
  assert.equal(env.el('redirect').disabled, true);
});

test('options POLICY_KEYS match isolated.js PREF_KEYS', () => {
  const isoKeys = vm.runInNewContext(ISOLATED_SRC.match(/const PREF_KEYS = (\[[\s\S]*?\]);/)[1]);
  const optKeys = vm.runInNewContext(OPTIONS_SRC.match(/const POLICY_KEYS = (\[[\s\S]*?\]);/)[1]);
  assert.deepEqual([...optKeys].sort(), [...isoKeys].sort());
});

test('options: network and clipboard default off, iframes defaults on, and all save', async () => {
  const env = createOptionsEnv({ omit: ['support', 'report'] });
  assert.equal(env.state.defaults.clipboard, false);
  assert.equal(env.state.defaults.network, false);
  assert.equal(env.state.defaults.iframes, true);
  env.el('clipboard').checked = true;
  env.el('network').checked = true;
  env.el('iframes').checked = false;
  await env.save();
  assert.equal(env.state.saved.clipboard, true);
  assert.equal(env.state.saved.network, true);
  assert.equal(env.state.saved.iframes, false);
});
