import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAIN_SCRIPTS, FRAME_MAIN_SCRIPTS, FRAME_ISOLATED_SCRIPTS } from '../../v3/worker/rules/scripts.js';
import { ROOT, readV3 } from '../helpers/events.mjs';
import { createWorkerEnv } from '../helpers/worker-env.mjs';

test('worker.js: activate() dirty-flag re-run and unique validate() IDs', async () => {
  let resolveUnregister;
  let unregisterCount = 0;
  const registeredCalls = [];
  const unregisteredIds = [];

  const { api, state } = createWorkerEnv({
    prefs: { enabled: true, hosts: ['example.com'] },
    chrome: {
      scripting: {
        unregisterContentScripts(arg) {
          if (arg && arg.ids) {
            unregisteredIds.push(...arg.ids);
            return Promise.resolve();
          }
          unregisterCount++;
          if (unregisterCount === 1) {
            return new Promise(r => { resolveUnregister = r; });
          }
          return Promise.resolve();
        },
        registerContentScripts(scripts) {
          registeredCalls.push(scripts.map(s => s.id));
          return Promise.resolve();
        },
        executeScript: () => Promise.resolve([])
      }
    }
  });

  state.listeners.storage({ hosts: { newValue: ['example.com'] } });
  assert.equal(unregisterCount, 1);

  state.listeners.storage({ hosts: { newValue: ['example.org'] } });
  assert.equal(unregisterCount, 1);

  resolveUnregister();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(unregisterCount, 2);

  registeredCalls.length = 0;
  unregisteredIds.length = 0;
  await Promise.all([api.validate(['a.com']), api.validate(['b.com'])]);

  assert.equal(registeredCalls.length, 2);
  const [idA] = registeredCalls[0];
  const [idB] = registeredCalls[1];
  assert.match(idA, /^test-/);
  assert.match(idB, /^test-/);
  assert.notEqual(idA, idB);
  assert.deepEqual(unregisteredIds.sort(), [idA, idB].sort());
});

test('worker.js: MAIN_SCRIPTS in activate() and applyNow() exist on disk and match', async () => {
  for (const rel of [...MAIN_SCRIPTS, ...FRAME_MAIN_SCRIPTS, ...FRAME_ISOLATED_SCRIPTS]) {
    assert.ok(fs.existsSync(path.join(ROOT, 'v3', rel)), `missing script file: v3/${rel}`);
  }

  const { api, state } = createWorkerEnv({
    prefs: { enabled: true, hosts: ['example.com'] }
  });
  assert.deepEqual(api.MAIN_SCRIPTS, MAIN_SCRIPTS);

  api.activate();
  await new Promise(r => setTimeout(r, 10));
  const mainEntry = state.registered[0].find(s => s.id === 'main');
  assert.ok(mainEntry);
  assert.deepEqual(mainEntry.js, MAIN_SCRIPTS);

  await api.applyNow(123);
  const mainExec = state.exec.find(c => c.world === 'MAIN');
  assert.ok(mainExec);
  assert.deepEqual(mainExec.files, MAIN_SCRIPTS);
});

test('manifest: declares declarativeNetRequestWithHostAccess and module service worker', () => {
  const manifest = JSON.parse(readV3('manifest.json'));
  assert.ok(manifest.permissions.includes('declarativeNetRequestWithHostAccess'));
  assert.equal(manifest.background.type, 'module');
});
