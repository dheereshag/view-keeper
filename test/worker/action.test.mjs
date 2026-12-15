import test from 'node:test';
import assert from 'node:assert/strict';
import { delay, lastOf } from '../helpers/events.mjs';
import { createWorkerEnv } from '../helpers/worker-env.mjs';

test('worker.js: clicking with "*" in the list keeps "*" and shows the star note', async () => {
  const { state } = createWorkerEnv({
    prefs: { hosts: ['*'] },
    frames: [{ frameId: 0, result: { hostname: 'a.com', protected: true } }]
  });
  state.listeners.click({ id: 1, url: 'https://a.com/' });
  await delay();
  assert.ok(state.sets.every(s => s.hosts.includes('*')), 'never drops "*"');
  assert.deepEqual(state.prefs.hosts, ['*']);
  assert.ok(state.titles.some(t => t.includes('title_star_note')));
});

test('worker.js: legacy reload runs even when the host list does not change', async () => {
  const { state } = createWorkerEnv({
    prefs: { hosts: [], reload: true },
    frames: [{ frameId: 0, result: { hostname: 'a.com', protected: true } }]
  });
  state.listeners.click({ id: 7, url: 'https://a.com/' });
  await delay();
  assert.deepEqual(state.reloads, [7]);
});

test('worker.js: applyNow injects MAIN before ISOLATED', async () => {
  const order = [];
  let releaseMain;
  const { api } = createWorkerEnv({
    executeScript(arg) {
      order.push(arg.world);
      if (arg.world === 'MAIN') {
        return new Promise(r => { releaseMain = r; });
      }
      return Promise.resolve([]);
    }
  });
  const p = api.applyNow(1);
  await delay(5);
  assert.deepEqual(order, ['MAIN']);
  releaseMain([]);
  await p;
  assert.deepEqual(order, ['MAIN', 'ISOLATED']);
});

test('worker.js: click survives executeScript resolving to nothing', async () => {
  const { state } = createWorkerEnv({ frames: undefined });
  state.listeners.click({ id: 1, url: 'https://a.com/' });
  await delay();
  assert.ok(state.badges.length > 0, 'something is painted instead of throwing');
});

test('worker.js: paint swallows rejections for closed tabs', async () => {
  const unhandled = [];
  const onUnhandled = e => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    const { api } = createWorkerEnv({
      setBadgeText: () => Promise.reject(new Error('No tab with id: 1'))
    });
    api.paint(1, 'x', [0, 0, 0, 255], 't');
    await delay();
    assert.equal(unhandled.length, 0);
  }
  finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('worker.js: mode() still opens the guide when no window is available', async () => {
  const { state } = createWorkerEnv({
    prefs: { 'mode-displayed': false, hosts: [] },
    getCurrent: () => Promise.reject(new Error('No current window'))
  });
  for (const fn of state.listeners.installed) {
    fn({ reason: 'update' });
  }
  await delay();
  assert.equal(state.created.length, 1);
});

test('worker.js: validate message rejects non-array hosts', async () => {
  const { state } = createWorkerEnv();
  const reply = await new Promise((resolve, reject) => {
    try {
      state.listeners.message({ method: 'validate', hosts: 'a.com' }, {}, resolve);
    }
    catch (e) {
      reject(e);
    }
  });
  assert.equal(typeof reply, 'string');
  assert.ok(reply.length > 0);
});

test('worker.js: star click on an unprotected page injects now', async () => {
  const { state } = createWorkerEnv({
    prefs: { hosts: ['*'] },
    frames: [{ frameId: 0, result: { hostname: 'a.com', protected: false } }]
  });
  state.listeners.click({ id: 1, url: 'https://a.com/' });
  await delay();
  assert.ok(state.exec.some(c => c.world === 'MAIN' && c.files), 'applyNow ran');
  assert.deepEqual(state.prefs.hosts, ['*']);
});

test('worker.js: star click with the extension disabled paints OFF', async () => {
  const { state } = createWorkerEnv({
    prefs: { hosts: ['*'], enabled: false },
    frames: [{ frameId: 0, result: { hostname: 'a.com', protected: true } }]
  });
  state.listeners.click({ id: 1, url: 'https://a.com/' });
  await delay();
  assert.equal(state.badges.at(-1), 'OFF');
});

test('worker.js: action click toggles only top host and applyNow respects iframes', async () => {
  const frames = [
    { frameId: 0, result: { hostname: 'top.com', protected: false } },
    { frameId: 7, result: { hostname: 'widget.com', protected: false } }
  ];

  const tpEnv = createWorkerEnv({ prefs: { hosts: ['youtube.com'], iframes: true }, frames });
  tpEnv.state.listeners.click({ id: 2, url: 'https://top.com/' });
  await delay();
  assert.deepEqual(lastOf(tpEnv.state.sets).hosts, ['youtube.com', 'top.com']);
  const directMain = tpEnv.state.exec.find(
    c => c.world === 'MAIN' && c.files?.includes('data/inject/main.js') && !c.files.includes('data/inject/frame.js')
  );
  const frameMain = tpEnv.state.exec.find(c => c.world === 'MAIN' && c.files?.includes('data/inject/frame.js'));
  assert.deepEqual(directMain.target.frameIds, [0]);
  assert.deepEqual(frameMain.target.frameIds, [7]);

  const noIframeEnv = createWorkerEnv({ prefs: { hosts: [], iframes: false }, frames });
  noIframeEnv.state.listeners.click({ id: 3, url: 'https://top.com/' });
  await delay();
  assert.deepEqual(lastOf(noIframeEnv.state.sets).hosts, ['top.com']);
  assert.equal(noIframeEnv.state.exec.some(c => c.files?.includes('data/inject/frame.js')), false);

  const offFrames = [
    { frameId: 0, result: { hostname: 'top.com', protected: true } },
    { frameId: 5, result: { hostname: 'youtube.com', protected: true } }
  ];
  const offEnv = createWorkerEnv({ prefs: { hosts: ['top.com', 'youtube.com'], iframes: true }, frames: offFrames });
  offEnv.state.listeners.click({ id: 4, url: 'https://top.com/' });
  await delay();
  assert.deepEqual(lastOf(offEnv.state.sets).hosts, ['youtube.com']);
});
