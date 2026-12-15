{
  const INSTALLED = Symbol.for('__lwys_ctv_installed__');
  const REG = Symbol.for('__lwys_ctv_reg__');
  const FRAME = Symbol.for('__lwys_ctv_frame__');

  /* set by frame.js: this frame was reached through the 'frames' registration */
  const frameMode = globalThis[FRAME] === true;
  delete globalThis[FRAME];

  const alreadyInstalled = () => {
    try {
      const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
      return Boolean(desc && desc.get && desc.get[INSTALLED]);
    }
    catch (e) {
      return false;
    }
  };

  /* the 'frames' registration also matches every top document; only iframes need it */
  if (alreadyInstalled() || (frameMode && window.top === window)) {
    delete globalThis[REG];
  }
  else {
    globalThis[REG] = {
      INSTALLED,
      patchers: [],
      core: {},
      frameMode
    };
  }
}
