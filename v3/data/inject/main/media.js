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
        wrapProtoMethod,
        realHidden,
        beforeVisibilityBlock
      } = ctx;

      /* Category G: PiP, WakeLock, AudioContext, MediaSession, XRSession */
      {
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
      }

      const wakeLockSentinels = new Set();
      let origWakeLockRequest = null;

      beforeVisibilityBlock.push(() => {
        if (!realHidden() && isActive('wakelock') && origWakeLockRequest && win.navigator?.wakeLock) {
          for (const item of wakeLockSentinels) {
            if (item.released) {
              origWakeLockRequest.call(win.navigator.wakeLock, item.type).then(sentinel => {
                item.sentinel = sentinel;
                item.released = false;
              }).catch(() => {});
            }
          }
        }
      });

      const wakeLockTarget = (win.WakeLock && win.WakeLock.prototype)
        ? win.WakeLock.prototype
        : win.navigator?.wakeLock;
      if (wakeLockTarget && typeof wakeLockTarget.request === 'function') {
        const origReq = wakeLockTarget.request;
        origWakeLockRequest = origReq;
        wrapProtoMethod(wakeLockTarget, 'request', {
          apply(target, self, args) {
            const type = args[0] || 'screen';
            return Reflect.apply(target, self, args).then(sentinel => {
              const record = { type, sentinel, released: false };
              wakeLockSentinels.add(record);
              if (sentinel && typeof sentinel.addEventListener === 'function') {
                sentinel.addEventListener('release', e => {
                  record.released = true;
                  if (isActive('wakelock') && realHidden()) {
                    block(e);
                  }
                }, true);
              }
              return new Proxy(sentinel, {
                get(t, prop) {
                  if (prop === 'released' && isActive('wakelock') && realHidden()) {
                    return false;
                  }
                  const val = Reflect.get(t, prop, t);
                  return typeof val === 'function' ? val.bind(t) : val;
                }
              });
            });
          }
        });
      }

      if (win.BaseAudioContext && win.BaseAudioContext.prototype) {
        const origState = Object.getOwnPropertyDescriptor(win.BaseAudioContext.prototype, 'state');
        if (origState) {
          defineProtoGetter(win.BaseAudioContext.prototype, 'state', function() {
            if (isActive('aggressive') && realHidden()) {
              return 'running';
            }
            return origState.get ? origState.get.call(this) : 'running';
          }, 'state');
        }
        win.addEventListener('statechange', e => {
          if (isActive('aggressive') && realHidden() && e.target instanceof win.BaseAudioContext) {
            block(e);
          }
        }, true);
      }

      if (win.MediaSession && win.MediaSession.prototype) {
        const origPlayback = Object.getOwnPropertyDescriptor(win.MediaSession.prototype, 'playbackState');
        if (origPlayback) {
          defineProtoGetter(win.MediaSession.prototype, 'playbackState', function() {
            if (isActive('aggressive') && realHidden()) {
              return 'playing';
            }
            return origPlayback.get ? origPlayback.get.call(this) : 'none';
          }, 'playbackState');
        }
      }

      if (win.XRSession && win.XRSession.prototype) {
        const origXrVis = Object.getOwnPropertyDescriptor(win.XRSession.prototype, 'visibilityState');
        if (origXrVis) {
          defineProtoGetter(win.XRSession.prototype, 'visibilityState', function() {
            if (isActive('aggressive') && realHidden()) {
              return 'visible';
            }
            return origXrVis.get ? origXrVis.get.call(this) : 'visible';
          }, 'visibilityState');
        }
      }
    });
  }
}
