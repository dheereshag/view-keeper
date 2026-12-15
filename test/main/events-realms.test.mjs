import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { makeEvent, makeEventTarget, closeOpenChannels } from '../helpers/events.mjs';
import { createMainEnv, createCapturingEnv, setPrefs } from '../helpers/main-env.mjs';

test.afterEach(closeOpenChannels);

test('main.js: skips disallowed unload addEventListener under Permissions Policy', () => {
  const calls = [];
  let vmWin;
  const { context } = createMainEnv({
    onProtoAddEventListener(type) {
      calls.push([this === vmWin ? 'win' : 'doc', type]);
    }
  });
  vmWin = vm.runInContext('window', context);
  let unloadAllowed = false;
  context.document.permissionsPolicy = {
    allowsFeature: name => (name === 'unload' ? unloadAllowed : true)
  };

  const fn = () => {};
  context.EventTarget.prototype.addEventListener.call(vmWin, 'unload', fn);
  context.EventTarget.prototype.addEventListener.call(context.document, 'unload', fn);
  assert.deepEqual(calls, []);

  unloadAllowed = true;
  context.EventTarget.prototype.addEventListener.call(vmWin, 'unload', fn);
  assert.deepEqual(calls, [['win', 'unload']]);
});

test('main.js: patchRealm lazily patches child realms (iframe contentWindow / contentDocument / window.open)', () => {
  const makeChildRealm = () => {
    const childWinTarget = makeEventTarget();
    class ChildDocument {}
    Object.defineProperties(ChildDocument.prototype, {
      visibilityState: { enumerable: true, configurable: true, get() { return 'hidden'; } },
      hidden: { enumerable: true, configurable: true, get() { return true; } }
    });
    ChildDocument.prototype.hasFocus = () => false;

    const childDoc = Object.create(ChildDocument.prototype);
    childDoc.documentElement = { tagName: 'HTML' };
    childDoc.body = { tagName: 'BODY' };

    const childWin = {
      Document: ChildDocument,
      document: childDoc,
      Function,
      addEventListener: childWinTarget.addEventListener.bind(childWinTarget),
      removeEventListener: childWinTarget.removeEventListener.bind(childWinTarget),
      dispatchEvent: childWinTarget.dispatchEvent.bind(childWinTarget)
    };
    childDoc.defaultView = childWin;
    return { childWin, childDoc };
  };

  const iframeRealm = makeChildRealm();
  const docRealm = makeChildRealm();
  const openRealm = makeChildRealm();

  const { context } = createMainEnv({
    setupContext(ctx) {
      Object.defineProperty(ctx.HTMLIFrameElement.prototype, 'contentWindow', {
        configurable: true,
        enumerable: true,
        get() { return iframeRealm.childWin; }
      });
      Object.defineProperty(ctx.HTMLIFrameElement.prototype, 'contentDocument', {
        configurable: true,
        enumerable: true,
        get() { return docRealm.childDoc; }
      });
      ctx.open = () => openRealm.childWin;
    }
  });
  iframeRealm.childWin.top = context.window;
  docRealm.childWin.top = context.window;
  openRealm.childWin.top = context.window;

  assert.equal(iframeRealm.childDoc.visibilityState, 'hidden');
  assert.equal(iframeRealm.childDoc.hidden, true);
  assert.equal(iframeRealm.childDoc.hasFocus(), false);

  const iframe = Object.create(context.HTMLIFrameElement.prototype);
  assert.equal(iframe.contentWindow, iframeRealm.childWin);
  assert.equal(iframeRealm.childDoc.visibilityState, 'visible');
  assert.equal(iframeRealm.childDoc.hidden, false);
  assert.equal(iframeRealm.childDoc.hasFocus(), true);

  assert.equal(iframe.contentDocument, docRealm.childDoc);
  assert.equal(docRealm.childDoc.visibilityState, 'visible');
  assert.equal(docRealm.childDoc.hidden, false);
  assert.equal(docRealm.childDoc.hasFocus(), true);

  assert.equal(context.open('about:blank'), openRealm.childWin);
  assert.equal(openRealm.childDoc.visibilityState, 'visible');
  assert.equal(openRealm.childDoc.hidden, false);
  assert.equal(openRealm.childDoc.hasFocus(), true);
});

test('events.js: same listener added for two suppressed types keeps per-type checks', async () => {
  const added = [];
  const { context } = createMainEnv({
    onProtoAddEventListener(type, fn) {
      added.push({ type, fn });
    }
  });
  await setPrefs(context, { visibility: false, lifecycle: true });

  let calls = 0;
  const listener = () => calls++;
  const add = context.EventTarget.prototype.addEventListener;
  add.call(context.document, 'freeze', listener);
  add.call(context.document, 'visibilitychange', listener);

  added.find(a => a.type === 'freeze').fn(makeEvent('freeze'));
  assert.equal(calls, 0, 'freeze is suppressed (lifecycle on)');
  added.find(a => a.type === 'visibilitychange').fn(makeEvent('visibilitychange'));
  assert.equal(calls, 1, 'visibilitychange is not suppressed (visibility off)');
});

test('events.js: one listener on document and on an XRSession keeps separate checks', async () => {
  const { context, realState, add } = createCapturingEnv();
  await setPrefs(context, { visibility: false });
  realState.hidden = true;
  let calls = 0;
  const listener = () => calls++;
  const xrFn = add(Object.create(context.XRSession.prototype), 'visibilitychange', listener);
  const docFn = add(context.document, 'visibilitychange', listener);
  xrFn(makeEvent('visibilitychange'));
  assert.equal(calls, 0, 'XRSession: aggressive + hidden -> suppressed');
  docFn(makeEvent('visibilitychange'));
  assert.equal(calls, 1, 'document: visibility off -> delivered');
});

test('events.js: handleEvent object listeners are wrapped too', () => {
  const { context, add } = createCapturingEnv();
  let calls = 0;
  const obj = { handleEvent() { calls++; } };
  const fn = add(context.document, 'visibilitychange', obj);
  assert.equal(typeof fn, 'function', 'a wrapper was registered instead of the object');
  fn(makeEvent('visibilitychange'));
  assert.equal(calls, 0, 'visibility on -> suppressed');
});
