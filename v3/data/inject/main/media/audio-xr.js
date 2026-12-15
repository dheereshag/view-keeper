{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        isActive,
        defineProtoGetter,
        realHidden,
        suppressTargetEvent
      } = ctx;

      /* Category G3: AudioContext, MediaSession & XRSession */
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
        suppressTargetEvent(win.BaseAudioContext.prototype, 'statechange', () => isActive('aggressive') && realHidden());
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
        suppressTargetEvent(win.XRSession.prototype, 'visibilitychange', () => isActive('aggressive') && realHidden());
      }
    });
  }
}
