{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        isActive,
        block,
        registerNative,
        defineProtoGetter,
        wrapProtoMethod,
        realHidden
      } = ctx;

      /* Category E: IdleDetector, UserActivation & Scheduling */
      if (typeof win.IdleDetector === 'function' && win.IdleDetector.prototype) {
        const IdleProto = win.IdleDetector.prototype;
        const origUserState = Object.getOwnPropertyDescriptor(IdleProto, 'userState');
        const origScreenState = Object.getOwnPropertyDescriptor(IdleProto, 'screenState');

        defineProtoGetter(IdleProto, 'userState', function() {
          if (isActive()) {
            return 'active';
          }
          return origUserState && origUserState.get ? origUserState.get.call(this) : 'active';
        }, 'userState');

        defineProtoGetter(IdleProto, 'screenState', function() {
          if (isActive()) {
            return 'unlocked';
          }
          return origScreenState && origScreenState.get ? origScreenState.get.call(this) : 'unlocked';
        }, 'screenState');

        if (typeof win.IdleDetector.requestPermission === 'function') {
          const origReqPerm = win.IdleDetector.requestPermission;
          const permProxy = new Proxy(origReqPerm, {
            apply(target, self, args) {
              if (isActive()) {
                return Promise.resolve('granted');
              }
              return Reflect.apply(target, self, args);
            }
          });
          registerNative(permProxy, origReqPerm, 'requestPermission');
          win.IdleDetector.requestPermission = permProxy;
        }

        const OrigIdleDetector = win.IdleDetector;
        const IdleProxy = new Proxy(OrigIdleDetector, {
          construct(target, args, newTarget) {
            const instance = Reflect.construct(target, args, newTarget);
            instance.addEventListener('change', e => {
              if (isActive() && realHidden()) {
                block(e);
              }
            }, true);
            return instance;
          }
        });
        registerNative(IdleProxy, OrigIdleDetector, 'IdleDetector');
        win.IdleDetector = IdleProxy;
      }

      if (win.UserActivation && win.UserActivation.prototype) {
        for (const prop of ['isActive', 'hasBeenActive']) {
          const origDesc = Object.getOwnPropertyDescriptor(win.UserActivation.prototype, prop);
          if (origDesc) {
            defineProtoGetter(win.UserActivation.prototype, prop, function() {
              if (isActive()) {
                return true;
              }
              return origDesc.get ? origDesc.get.call(this) : false;
            }, prop);
          }
        }
      }

      const schedulingTarget = (win.Scheduling && win.Scheduling.prototype)
        ? win.Scheduling.prototype
        : win.navigator?.scheduling;
      if (schedulingTarget && typeof schedulingTarget.isInputPending === 'function') {
        wrapProtoMethod(schedulingTarget, 'isInputPending', {
          apply(target, self, args) {
            if (isActive() && realHidden()) {
              return false;
            }
            return Reflect.apply(target, self, args);
          }
        });
      }
    });
  }
}
