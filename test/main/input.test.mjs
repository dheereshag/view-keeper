import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { makeEvent, delay, closeOpenChannels } from '../helpers/events.mjs';
import { createMainEnv, createCapturingEnv, setPrefs } from '../helpers/main-env.mjs';

test.afterEach(closeOpenChannels);

test('main.js: focusin/focusout (!realHasFocus check), pointerleave/pointerout, moz*, freeze/resume, prerendering', () => {
  const { context, realState } = createMainEnv();

  realState.hasFocus = false;
  const innerEl = { tagName: 'INPUT' };
  const fiBlocked = makeEvent('focusin', { target: innerEl, relatedTarget: null });
  context.dispatchEvent(fiBlocked);
  assert.equal(fiBlocked.defaultPrevented, true);
  assert.equal(fiBlocked._stopImmediate, true);

  const foBlocked = makeEvent('focusout', { target: innerEl, relatedTarget: null });
  context.dispatchEvent(foBlocked);
  assert.equal(foBlocked.defaultPrevented, true);

  realState.hasFocus = true;
  const fiAllowed = makeEvent('focusin', { target: innerEl, relatedTarget: null });
  context.dispatchEvent(fiAllowed);
  assert.equal(fiAllowed.defaultPrevented, false);

  const plDoc = makeEvent('pointerleave', { target: context.document.documentElement, relatedTarget: innerEl });
  context.dispatchEvent(plDoc);
  assert.equal(plDoc.defaultPrevented, true);

  const plInner = makeEvent('pointerleave', { target: innerEl, relatedTarget: context.document.body });
  context.dispatchEvent(plInner);
  assert.equal(plInner.defaultPrevented, false);

  const meDoc = makeEvent('mouseenter', { target: context.document.documentElement, relatedTarget: innerEl });
  context.dispatchEvent(meDoc);
  assert.equal(meDoc.defaultPrevented, true);

  const peNull = makeEvent('pointerenter', { target: innerEl, relatedTarget: null });
  context.dispatchEvent(peNull);
  assert.equal(peNull.defaultPrevented, true);

  const peInner = makeEvent('pointerenter', { target: innerEl, relatedTarget: context.document.body });
  context.dispatchEvent(peInner);
  assert.equal(peInner.defaultPrevented, false);

  const poNull = makeEvent('pointerout', { target: innerEl, relatedTarget: null });
  context.dispatchEvent(poNull);
  assert.equal(poNull.defaultPrevented, true);

  const poInner = makeEvent('pointerout', { target: innerEl, relatedTarget: context.document.body });
  context.dispatchEvent(poInner);
  assert.equal(poInner.defaultPrevented, false);

  const mozVis = makeEvent('mozvisibilitychange', { target: context.document });
  context.dispatchEvent(mozVis);
  assert.equal(mozVis.defaultPrevented, true);

  const preEv = makeEvent('prerenderingchange', { target: context.document });
  context.dispatchEvent(preEv);
  assert.equal(preEv.defaultPrevented, true);

  const freezeEv = makeEvent('freeze', { target: context.document });
  context.dispatchEvent(freezeEv);
  assert.equal(freezeEv.defaultPrevented, true);

  const resumeEv = makeEvent('resume', { target: context.document });
  context.dispatchEvent(resumeEv);
  assert.equal(resumeEv.defaultPrevented, true);
});

test('main.js: IdleDetector spoofing', async () => {
  const { context, realState, idleInstances } = createMainEnv();

  assert.equal(await context.IdleDetector.requestPermission(), 'granted');

  const detector = new context.IdleDetector();
  assert.equal(detector.userState, 'active');
  assert.equal(detector.screenState, 'unlocked');

  realState.hidden = true;
  const changeEv = makeEvent('change');
  idleInstances[0].dispatchEvent(changeEv);
  assert.equal(changeEv.defaultPrevented, true);
});

test('main.js: navigation push/replace/reload blocking when hidden', () => {
  const { context, realState, navObj } = createMainEnv();
  realState.hidden = true;

  for (const navigationType of ['push', 'replace', 'reload']) {
    const ev = makeEvent('navigate', {
      navigationType,
      cancelable: true,
      destination: { url: 'https://example.com/next' }
    });
    navObj.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, true, `${navigationType} should be prevented`);
  }

  const nonCancelable = makeEvent('navigate', {
    navigationType: 'push',
    cancelable: false,
    destination: { url: 'https://example.com/non-cancel' }
  });
  navObj.dispatchEvent(nonCancelable);

  const beforeUnload = makeEvent('beforeunload', { returnValue: '' });
  context.dispatchEvent(beforeUnload);
  assert.equal(beforeUnload.defaultPrevented, true);
  assert.equal(beforeUnload.returnValue, 'no');
});

test('lifecycle.js: visibilitychange hook runs even though visibility blocks the event', () => {
  const meta = {
    attrs: { content: '5; url=/next' },
    hasAttribute(n) { return n in this.attrs; },
    getAttribute(n) { return this.attrs[n]; },
    setAttribute(n, v) { this.attrs[n] = v; },
    removeAttribute(n) { delete this.attrs[n]; }
  };
  const { context, realState, navObj } = createMainEnv({
    setupContext(ctx) {
      ctx.document.querySelectorAll = () => [meta];
    }
  });

  realState.hidden = true;
  context.dispatchEvent(makeEvent('visibilitychange', { target: context.document }));
  assert.equal(meta.hasAttribute('content'), false, 'meta refresh must be neutralized on hide');

  navObj.dispatchEvent(makeEvent('navigate', {
    navigationType: 'push',
    cancelable: false,
    destination: { url: 'https://example.com/x' }
  }));
  assert.equal(context._listenerCount('beforeunload'), 1);

  realState.hidden = false;
  context.dispatchEvent(makeEvent('visibilitychange', { target: context.document }));
  assert.equal(context._listenerCount('beforeunload'), 0, 'beforeunload guard must be removed on show');
});

test('focus.js: element blur/focusout caused by the window losing focus are blocked', () => {
  const { context, realState } = createMainEnv();
  const input = { tagName: 'INPUT' };
  realState.hasFocus = false;
  for (const type of ['blur', 'focusout']) {
    const ev = makeEvent(type, { target: input, relatedTarget: null });
    context.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, true, `${type} on the element`);
  }
});

test('focus.js: element focus/focusin caused by the window regaining focus are blocked', async () => {
  const { context, realState } = createMainEnv();
  const vmWin = vm.runInContext('window', context);
  const input = { tagName: 'INPUT' };

  realState.hasFocus = false;
  context.dispatchEvent(makeEvent('blur', { target: vmWin }));
  realState.hasFocus = true;
  context.dispatchEvent(makeEvent('focus', { target: vmWin }));
  for (const type of ['focus', 'focusin']) {
    const ev = makeEvent(type, { target: input, relatedTarget: null });
    context.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, true, `${type} on regain`);
  }

  await delay(5);
  const later = makeEvent('focus', { target: input, relatedTarget: null });
  context.dispatchEvent(later);
  assert.equal(later.defaultPrevented, false, 'a later first focus in the page passes');
});

test('focus.js: in-page focus moves are not blocked', () => {
  const { context } = createMainEnv();
  const a = { tagName: 'INPUT' };
  const b = { tagName: 'INPUT' };
  for (const [type, target, relatedTarget] of [
    ['blur', a, b], ['focusout', a, b], ['focus', b, a], ['focusin', b, a], ['focus', a, null]
  ]) {
    const ev = makeEvent(type, { target, relatedTarget });
    context.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, false, `${type} relatedTarget=${relatedTarget && 'el'}`);
  }
});

test('focus.js: focus moving into a child frame and back is not blocked', () => {
  const { context, realState } = createMainEnv();
  const vmWin = vm.runInContext('window', context);
  const input = { tagName: 'INPUT' };
  realState.hasFocus = true;
  context.dispatchEvent(makeEvent('blur', { target: vmWin }));
  const out = makeEvent('blur', { target: input, relatedTarget: null });
  context.dispatchEvent(out);
  assert.equal(out.defaultPrevented, false, 'element blur when clicking into an iframe');
  context.dispatchEvent(makeEvent('focus', { target: vmWin }));
  const back = makeEvent('focus', { target: input, relatedTarget: null });
  context.dispatchEvent(back);
  assert.equal(back.defaultPrevented, false, 'element focus when coming back from the iframe');
});

test('mouse.js: mouseover/pointerover re-entering the window after leaving it are blocked', () => {
  const { context } = createMainEnv();
  const el = { tagName: 'DIV' };
  for (const [outType, overType] of [['mouseout', 'mouseover'], ['pointerout', 'pointerover']]) {
    context.dispatchEvent(makeEvent(outType, { target: el, relatedTarget: null, pointerType: 'mouse' }));
    const back = makeEvent(overType, { target: el, relatedTarget: null, pointerType: 'mouse' });
    context.dispatchEvent(back);
    assert.equal(back.defaultPrevented, true, `${overType} coming back`);
    const inside = makeEvent(overType, { target: context.document.body, relatedTarget: el });
    context.dispatchEvent(inside);
    assert.equal(inside.defaultPrevented, false, `${overType} inside the page`);
  }
});

test('mouse.js: the first hover after load and touch pointers are not blocked', () => {
  const { context } = createMainEnv();
  const el = { tagName: 'DIV' };
  for (const type of ['mouseover', 'pointerover']) {
    const first = makeEvent(type, { target: el, relatedTarget: null, pointerType: 'mouse' });
    context.dispatchEvent(first);
    assert.equal(first.defaultPrevented, false, `first ${type}`);
  }
  context.dispatchEvent(makeEvent('pointerout', { target: el, relatedTarget: null, pointerType: 'touch' }));
  const tap = makeEvent('pointerover', { target: el, relatedTarget: null, pointerType: 'touch' });
  context.dispatchEvent(tap);
  assert.equal(tap.defaultPrevented, false, 'touch pointerover');
});

test('clipboard.js: hides clipboard/contextmenu events when enabled without calling preventDefault', async () => {
  let onCopyHandler = null;
  let onCopyCalls = 0;
  const { context } = createMainEnv({
    setupContext(ctx) {
      Object.defineProperty(ctx.Document.prototype, 'oncopy', {
        configurable: true,
        enumerable: true,
        get() { return onCopyHandler; },
        set(fn) { onCopyHandler = fn; }
      });
    }
  });
  context.document.oncopy = () => onCopyCalls++;

  // Default off -> events propagate normally
  const offCopy = makeEvent('copy', { target: context.document.body });
  context.dispatchEvent(offCopy);
  assert.equal(offCopy._stopImmediate, false);
  onCopyHandler(offCopy);
  assert.equal(onCopyCalls, 1);

  // Opt-in on -> propagation stopped so page cannot log/block, defaultPrevented stays false
  await setPrefs(context, { clipboard: true });
  for (const type of ['copy', 'cut', 'paste', 'contextmenu', 'selectstart']) {
    const ev = makeEvent(type, { target: context.document.body });
    context.dispatchEvent(ev);
    assert.equal(ev._stopPropagation, true, `${type} stops propagation`);
    assert.equal(ev._stopImmediate, true, `${type} stops immediate propagation`);
    assert.equal(ev.defaultPrevented, false, `${type} preserves native default action`);
  }
  onCopyHandler(makeEvent('copy'));
  assert.equal(onCopyCalls, 1, 'inline oncopy suppressed when clipboard is active');

  // Clipboard keyboard shortcuts stopped without preventDefault; regular keys pass
  for (const keyInit of [
    { key: 'c', ctrlKey: true },
    { key: 'V', metaKey: true },
    { key: 'x', ctrlKey: true },
    { key: 'Insert', shiftKey: true }
  ]) {
    const kd = makeEvent('keydown', { ...keyInit, target: context.document.body });
    const ku = makeEvent('keyup', { ...keyInit, target: context.document.body });
    context.dispatchEvent(kd);
    context.dispatchEvent(ku);
    assert.equal(kd._stopImmediate, true, `keydown ${keyInit.key} stopped`);
    assert.equal(ku._stopImmediate, true, `keyup ${keyInit.key} stopped`);
    assert.equal(kd.defaultPrevented, false, `keydown ${keyInit.key} preserves native shortcut`);
  }
  const regularKey = makeEvent('keydown', { key: 'c', target: context.document.body });
  context.dispatchEvent(regularKey);
  assert.equal(regularKey._stopImmediate, false, 'normal typing key passes');

  // beforeinput paste stopped without preventDefault; InputEvent inputType & dataTransfer masked
  const pasteEv = new context.InputEvent('beforeinput', {
    inputType: 'insertFromPaste',
    dataTransfer: { getData: () => 'secret' }
  });
  context.dispatchEvent(pasteEv);
  assert.equal(pasteEv._stopImmediate, true);
  assert.equal(pasteEv.defaultPrevented, false);
  assert.equal(pasteEv.inputType, 'insertText');
  assert.equal(pasteEv.dataTransfer, null);

  const cutEv = new context.InputEvent('input', { inputType: 'deleteByCut' });
  assert.equal(cutEv.inputType, 'deleteContentBackward');

  // Clipboard.prototype clipboardchange listener is suppressed when clipboard is active
  const cap = createCapturingEnv();
  const cb = Object.create(cap.context.Clipboard.prototype);
  let cbCalls = 0;
  const wrappedCb = cap.add(cb, 'clipboardchange', () => cbCalls++);
  wrappedCb.call(cb, makeEvent('clipboardchange'));
  assert.equal(cbCalls, 1, 'clipboard off -> clipboardchange delivered');
  await setPrefs(cap.context, { clipboard: true });
  wrappedCb.call(cb, makeEvent('clipboardchange'));
  assert.equal(cbCalls, 1, 'clipboard on -> clipboardchange suppressed');
});

test('inline on* wrappers suppress onmouseleave and onpagehide at document boundaries', () => {
  let onLeaveHandler = null;
  let onHideHandler = null;
  let leaveCalls = 0;
  let hideCalls = 0;

  const { context } = createMainEnv({
    setupContext(ctx) {
      Object.defineProperty(ctx.Document.prototype, 'onmouseleave', {
        configurable: true,
        enumerable: true,
        get() { return onLeaveHandler; },
        set(fn) { onLeaveHandler = fn; }
      });
      Object.defineProperty(ctx, 'onpagehide', {
        configurable: true,
        enumerable: true,
        get() { return onHideHandler; },
        set(fn) { onHideHandler = fn; }
      });
    }
  });

  const leaveFn = () => leaveCalls++;
  const hideFn = () => hideCalls++;
  context.document.onmouseleave = leaveFn;
  context.onpagehide = hideFn;
  assert.equal(context.document.onmouseleave, leaveFn);
  assert.equal(context.onpagehide, hideFn);

  onLeaveHandler(makeEvent('mouseleave', { target: context.document.documentElement, relatedTarget: null }));
  onHideHandler(makeEvent('pagehide'));
  assert.equal(leaveCalls, 0);
  assert.equal(hideCalls, 0);

  onLeaveHandler(makeEvent('mouseleave', { target: { tagName: 'DIV' }, relatedTarget: context.document.body }));
  assert.equal(leaveCalls, 1, 'inner element mouseleave passes');
});
