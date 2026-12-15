import test from 'node:test';
import assert from 'node:assert/strict';
import { delay, lastOf } from '../helpers/events.mjs';
import { createWorkerEnv, activateWorker } from '../helpers/worker-env.mjs';

test('worker.js: blocks third-party data requests from listed sites', async () => {
  const state = await activateWorker({ hosts: ['abc.com', '*.x.com', 'x.com'], network: true });
  const update = lastOf(state.netRules);
  assert.deepEqual(update.removeRuleIds, [1]);
  assert.equal(update.addRules.length, 1);
  const [rule] = update.addRules;
  assert.deepEqual(rule.action, { type: 'block' });
  assert.equal(rule.condition.domainType, 'thirdParty');
  assert.deepEqual(rule.condition.resourceTypes, ['xmlhttprequest', 'ping', 'websocket', 'webtransport']);
  assert.deepEqual(rule.condition.initiatorDomains, ['abc.com', 'x.com']);
  assert.equal('excludedInitiatorDomains' in rule.condition, false);
});

test('worker.js: "*" blocks third-party data requests from every site', async () => {
  const state = await activateWorker({ hosts: ['*'], network: true });
  const [rule] = lastOf(state.netRules).addRules;
  assert.equal('initiatorDomains' in rule.condition, false);
});

test('worker.js: the network rule is removed when off, disabled or the list is empty', async () => {
  for (const prefs of [
    { hosts: ['abc.com'] },
    { hosts: ['abc.com'], network: false },
    { hosts: ['abc.com'], network: true, enabled: false },
    { hosts: [], network: true }
  ]) {
    const update = lastOf((await activateWorker(prefs)).netRules);
    assert.deepEqual(update, { removeRuleIds: [1], addRules: [] }, JSON.stringify(prefs));
  }
});

test('worker.js: a "network" policy exempts that site from the network rule', async () => {
  const state = await activateWorker({
    hosts: ['abc.com', 'def.com'],
    network: true,
    policies: { '*.DEF.COM': ['network'], 'ghi.com': ['blur'] }
  });
  const [rule] = lastOf(state.netRules).addRules;
  assert.deepEqual(rule.condition.excludedInitiatorDomains, ['def.com']);
});

test('worker.js: DNR handles wildcard "*" policy, invalid hosts, and DNR rejection gracefully', async () => {
  const starPolicy = await activateWorker({
    hosts: ['abc.com'],
    network: true,
    policies: { '*': ['network'] }
  });
  assert.deepEqual(lastOf(starPolicy.netRules), { removeRuleIds: [1], addRules: [] });

  const badHosts = await activateWorker({
    hosts: ['bad*host', 'a..b'],
    network: true
  });
  assert.deepEqual(lastOf(badHosts.netRules), { removeRuleIds: [1], addRules: [] });

  let calls = 0;
  const { api, state } = createWorkerEnv({
    prefs: { hosts: ['abc.com'], network: true },
    chrome: {
      declarativeNetRequest: {
        updateDynamicRules(arg) {
          state.netRules.push(JSON.parse(JSON.stringify(arg)));
          calls++;
          if (calls === 1 && arg.addRules.length) {
            return Promise.reject(new Error('Invalid domain'));
          }
          return Promise.resolve();
        }
      }
    }
  });
  api.activate();
  await delay();
  assert.equal(state.netRules.length, 2);
  assert.deepEqual(lastOf(state.netRules), { removeRuleIds: [1], addRules: [] });
  assert.equal(state.badges.length, 0, 'DNR error must not paint error badge');
});

test('worker.js: changing network, iframes or policies re-applies the rules', async () => {
  const { state } = createWorkerEnv({ prefs: { hosts: ['abc.com'], network: true } });
  for (const key of ['network', 'iframes', 'policies']) {
    const before = state.netRules.length;
    state.listeners.storage({ [key]: { newValue: false } });
    await delay();
    assert.equal(state.netRules.length, before + 1, key);
  }
});
