{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        doc,
        Doc,
        isActive,
        block,
        defineProtoGetter,
        realHidden
      } = ctx;

      /* Category G1: Picture-in-Picture */
      const origPipEl = Object.getOwnPropertyDescriptor(Doc.prototype, 'pictureInPictureElement');
      let lastPipElement = null;
      const readRealPip = () => {
        try {
          return origPipEl && origPipEl.get ? origPipEl.get.call(doc) : null;
        }
        catch (e) {
          return null;
        }
      };

      if (origPipEl) {
        defineProtoGetter(Doc.prototype, 'pictureInPictureElement', function() {
          if (!(this instanceof Doc)) {
            throw new TypeError('Illegal invocation');
          }
          if (isActive('pip') && realHidden()) {
            return lastPipElement;
          }
          return readRealPip();
        }, 'pictureInPictureElement');
      }

      for (const ev of ['enterpictureinpicture', 'leavepictureinpicture', 'webkitpresentationmodechanged']) {
        win.addEventListener(ev, e => {
          if (!realHidden()) {
            lastPipElement = readRealPip();
          }
          else if (isActive('pip')) {
            block(e);
          }
        }, true);
      }

      if (win.documentPictureInPicture && typeof win.documentPictureInPicture.addEventListener === 'function') {
        win.documentPictureInPicture.addEventListener('enter', e => {
          if (isActive('pip') && realHidden()) {
            block(e);
          }
        }, true);
      }
    });
  }
}
