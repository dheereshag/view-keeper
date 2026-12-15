import test from 'node:test';
import assert from 'node:assert/strict';
import { MAIN_SCRIPTS, FRAME_MAIN_SCRIPTS, FRAME_ISOLATED_SCRIPTS } from '../../v3/worker/rules/scripts.js';
import { lastOf } from '../helpers/events.mjs';
import { activateWorker } from '../helpers/worker-env.mjs';

test('worker.js: third-party iframes get the frame-mode scripts in every frame but listed sites', async () => {
  const state = await activateWorker({ hosts: ['abc.com', '*.x.com'] });
  const scripts = lastOf(state.registered);
  assert.deepEqual(scripts.map(s => s.id), ['main', 'isolated', 'frames', 'frames-isolated']);
  const frames = scripts.find(s => s.id === 'frames');
  const framesIso = scripts.find(s => s.id === 'frames-isolated');
  for (const s of [frames, framesIso]) {
    assert.deepEqual(s.matches, ['*://*/*']);
    assert.deepEqual(s.excludeMatches, ['*://abc.com/*', '*://*.x.com/*']);
    assert.equal(s.allFrames, true);
    assert.equal(s.matchOriginAsFallback, true);
    assert.equal(s.runAt, 'document_start');
  }
  assert.equal(frames.world, 'MAIN');
  assert.deepEqual(frames.js, FRAME_MAIN_SCRIPTS);
  assert.deepEqual(frames.js, ['data/inject/frame.js', ...MAIN_SCRIPTS]);
  assert.equal(framesIso.world, 'ISOLATED');
  assert.deepEqual(framesIso.js, FRAME_ISOLATED_SCRIPTS);
});

test('worker.js: no frame-mode scripts with the option off or with "*"', async () => {
  for (const prefs of [{ hosts: ['abc.com'], iframes: false }, { hosts: ['*'] }]) {
    const scripts = lastOf((await activateWorker(prefs)).registered);
    assert.deepEqual(scripts.map(s => s.id), ['main', 'isolated'], JSON.stringify(prefs));
  }
});
