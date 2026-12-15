import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { makeEvent, closeOpenChannels } from '../helpers/events.mjs';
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

test('window-geometry.js: freezes window metrics and blocks resize while hidden', () => {
  let width = 1280;
  let screenX = 100;
  let onResizeCalls = 0;
  let onVisCalls = 0;
  let onVisHandler = null;
  let onResizeHandler = null;

  const { context, realState } = createMainEnv({
    setupContext(ctx) {
      Object.defineProperty(ctx, 'outerWidth', {
        configurable: true,
        enumerable: true,
        get() { return width; }
      });
      Object.defineProperty(ctx, 'screenX', {
        configurable: true,
        enumerable: true,
        get() { return screenX; }
      });
      Object.defineProperty(ctx, 'onresize', {
        configurable: true,
        enumerable: true,
        get() { return onResizeHandler; },
        set(fn) { onResizeHandler = fn; }
      });
      Object.defineProperty(ctx.Document.prototype, 'onvisibilitychange', {
        configurable: true,
        enumerable: true,
        get() { return onVisHandler; },
        set(fn) { onVisHandler = fn; }
      });
    }
  });

  const vmWin = vm.runInContext('window', context);
  vmWin.onresize = () => onResizeCalls++;
  context.document.onvisibilitychange = () => onVisCalls++;
  assert.equal(vmWin.outerWidth, 1280);
  assert.equal(vmWin.screenX, 100);

  // While hidden, metrics remain frozen and resize/onresize/onvisibilitychange are blocked
  realState.hidden = true;
  width = 800;
  screenX = 0;
  const hiddenResize = makeEvent('resize', { target: vmWin });
  context.dispatchEvent(hiddenResize);
  assert.equal(hiddenResize.defaultPrevented, true);
  onResizeHandler(hiddenResize);
  onVisHandler(makeEvent('visibilitychange'));
  assert.equal(onResizeCalls, 0);
  assert.equal(onVisCalls, 0);
  assert.equal(vmWin.outerWidth, 1280);
  assert.equal(vmWin.screenX, 100);

  // Returning visible refreshes snapshot from live geometry
  realState.hidden = false;
  context.dispatchEvent(makeEvent('visibilitychange', { target: context.document }));
  assert.equal(vmWin.outerWidth, 800);
  assert.equal(vmWin.screenX, 0);
});
