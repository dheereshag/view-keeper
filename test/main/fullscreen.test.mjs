import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEvent, closeOpenChannels } from '../helpers/events.mjs';
import { createMainEnv, setPrefs } from '../helpers/main-env.mjs';

test.afterEach(closeOpenChannels);

test('fullscreen.js: fullscreen exit while hidden keeps the recorded element', async () => {
  const { context, realState } = createMainEnv();
  await setPrefs(context, { fullscreen: true });

  const el = { tagName: 'VIDEO' };
  realState.fullscreenElement = el;
  context.dispatchEvent(makeEvent('fullscreenchange', { target: context.document }));

  realState.hidden = true;
  realState.fullscreenElement = null;
  const ev = makeEvent('fullscreenchange', { target: context.document });
  context.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(context.document.fullscreenElement, el);
  assert.equal(context.document.fullscreen, true);
});

test('fullscreen.js: resize is only blocked while a fullscreen state is being spoofed', async () => {
  const { context, realState } = createMainEnv();
  await setPrefs(context, { fullscreen: true, aggressive: false });

  realState.hidden = true;
  const r1 = makeEvent('resize', { target: context.window });
  context.dispatchEvent(r1);
  assert.equal(r1.defaultPrevented, false, 'not fullscreen -> resize passes');

  realState.hidden = false;
  realState.fullscreenElement = { tagName: 'DIV' };
  context.dispatchEvent(makeEvent('fullscreenchange', { target: context.document }));
  realState.hidden = true;
  const r2 = makeEvent('resize', { target: context.window });
  context.dispatchEvent(r2);
  assert.equal(r2.defaultPrevented, true, 'fullscreen spoofed -> resize blocked');
});

test('fullscreen.js: setting onchange on a spoofed MediaQueryList does not throw', async () => {
  let handler = null;
  const { context, realState } = createMainEnv({
    setupContext(ctx) {
      ctx.matchMedia = query => {
        const mql = { media: query, matches: false };
        Object.defineProperty(mql, 'onchange', {
          configurable: true,
          get() {
            if (this !== mql) {
              throw new TypeError('Illegal invocation');
            }
            return handler;
          },
          set(v) {
            if (this !== mql) {
              throw new TypeError('Illegal invocation');
            }
            handler = v;
          }
        });
        return mql;
      };
    }
  });
  await setPrefs(context, { fullscreen: true });
  realState.fullscreenElement = { tagName: 'DIV' };
  context.dispatchEvent(makeEvent('fullscreenchange', { target: context.document }));
  realState.hidden = true;

  const mql = context.matchMedia('(display-mode: fullscreen)');
  assert.equal(mql.matches, true);
  const fn = () => {};
  mql.onchange = fn;
  assert.equal(handler, fn);
});

test('fullscreen.js: keeps fullscreen spoofed when exiting via Escape while visible until page calls exitFullscreen()', async () => {
  let width = 1280;
  const { context, realState } = createMainEnv({
    setupContext(ctx) {
      Object.defineProperty(ctx, 'outerWidth', {
        configurable: true,
        enumerable: true,
        get() { return width; }
      });
    }
  });
  await setPrefs(context, { fullscreen: true });

  const el = { tagName: 'VIDEO' };
  width = 1920;
  realState.fullscreenElement = el;
  context.dispatchEvent(makeEvent('resize', { target: context.window }));
  context.dispatchEvent(makeEvent('fullscreenchange', { target: context.document }));
  assert.equal(context.document.fullscreenElement, el);

  // User presses Escape while tab stays visible
  const escDown = makeEvent('keydown', { key: 'Escape', code: 'Escape', target: context.document.body });
  context.dispatchEvent(escDown);
  assert.equal(escDown._stopImmediate, true, 'Escape keydown hidden from page');
  assert.equal(escDown.defaultPrevented, false, 'Escape default action not prevented');

  // Chrome exits fullscreen and shrinks viewport
  realState.fullscreenElement = null;
  width = 1280;
  const resizeEv = makeEvent('resize', { target: context.window });
  context.dispatchEvent(resizeEv);
  const fsExitEv = makeEvent('fullscreenchange', { target: context.document });
  context.dispatchEvent(fsExitEv);

  assert.equal(resizeEv.defaultPrevented, true, 'resize blocked after Escape exit');
  assert.equal(fsExitEv.defaultPrevented, true, 'fullscreenchange blocked after Escape exit');
  assert.equal(context.document.fullscreenElement, el, 'fullscreenElement remains spoofed');
  assert.equal(context.document.fullscreen, true);
  assert.equal(context.matchMedia('(display-mode: fullscreen)').matches, true);
  assert.equal(context.outerWidth, 1920, 'fullscreen width remains frozen');

  // Page explicitly calls document.exitFullscreen() -> resolves cleanly and restores state
  await context.document.exitFullscreen();
  assert.equal(context.document.fullscreenElement, null);
  assert.equal(context.document.fullscreen, false);
  assert.equal(context.outerWidth, 1280);
});
