import test from 'node:test';
import assert from 'node:assert/strict';
import { closeOpenChannels } from '../helpers/events.mjs';
import { createMainEnv } from '../helpers/main-env.mjs';

test.afterEach(closeOpenChannels);

test('main.js: PerformanceObserver & PerformanceNavigationTiming.activationStart', () => {
  const { context, perfObserverInstances } = createMainEnv();

  const visEntries = context.performance.getEntriesByType('visibility-state');
  assert.equal(visEntries.length, 2);
  assert.ok(visEntries.every(e => e.name === 'visible'));
  assert.equal(context.performance.getEntriesByName('hidden', 'visibility-state').length, 0);

  let observedList = null;
  const obs = new context.PerformanceObserver(list => {
    observedList = list;
  });
  obs.observe({ type: 'visibility-state' });
  perfObserverInstances[0].trigger([
    { entryType: 'visibility-state', name: 'hidden', startTime: 50 },
    { entryType: 'mark', name: 'm1', startTime: 60 }
  ]);

  assert.ok(observedList);
  assert.equal(observedList.getEntries().length, 2);
  assert.equal(observedList.getEntries()[0].name, 'visible');
  assert.equal(observedList.getEntriesByName('hidden', 'visibility-state').length, 0);

  const navTiming = Object.create(context.PerformanceNavigationTiming.prototype);
  assert.equal(navTiming.activationStart, 0);
});

test('visibility.js: getEntriesByName("hidden") without a type hides visibility-state entries', () => {
  const { context } = createMainEnv();
  assert.equal(context.performance.getEntriesByName('hidden').length, 0);
});
