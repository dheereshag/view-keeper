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
