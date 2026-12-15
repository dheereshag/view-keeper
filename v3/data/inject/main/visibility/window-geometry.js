{
  const reg = globalThis[Symbol.for('__lwys_ctv_reg__')];
  if (reg) {
    reg.patchers.push(ctx => {
      const {
        win,
        doc,
        isActive,
        block,
        defineProtoGetter,
        wrapOnEventSetter,
        realHidden,
        beforeVisibilityBlock
      } = ctx;

      /* Category A3: Hidden-tab Resize Blocking & Window Geometry Freeze */
      const METRIC_PROPS = [
        'outerWidth',
        'outerHeight',
        'innerWidth',
        'innerHeight',
        'screenX',
        'screenY',
        'screenLeft',
        'screenTop'
      ];

      const metrics = [];
      const WinProto = win.Window?.prototype;
      for (const prop of METRIC_PROPS) {
        const protoDesc = WinProto && Object.getOwnPropertyDescriptor(WinProto, prop);
        const ownDesc = Object.getOwnPropertyDescriptor(win, prop);
        const target = protoDesc ? WinProto : (ownDesc ? win : null);
        const origDesc = protoDesc || ownDesc;
        if (target && origDesc && origDesc.configurable) {
          metrics.push({ prop, target, origDesc });
        }
      }

      const readMetric = ({ origDesc }) => {
        try {
          return origDesc.get ? origDesc.get.call(win) : origDesc.value;
        }
        catch (e) {
          return undefined;
        }
      };

      const lastVisibleMetrics = Object.create(null);
      const snapshot = () => {
        for (const m of metrics) {
          const val = readMetric(m);
          if (val !== undefined) {
            lastVisibleMetrics[m.prop] = val;
          }
        }
      };
      snapshot();
      ctx.refreshWindowMetrics = () => {
        if (!realHidden() && !ctx.fullscreen?.isActiveSpoof()) {
          snapshot();
        }
      };

      const isWinReceiver = self => self === win || (self != null && self.document === doc);
      const isGeometrySpoofed = () => (
        (isActive('aggressive') && realHidden()) ||
        Boolean(ctx.fullscreen?.isActiveSpoof())
      );

      for (const m of metrics) {
        defineProtoGetter(m.target, m.prop, function() {
          if (!isWinReceiver(this)) {
            return m.origDesc.get ? m.origDesc.get.call(this) : m.origDesc.value;
          }
          if (isGeometrySpoofed() && m.prop in lastVisibleMetrics) {
            return lastVisibleMetrics[m.prop];
          }
          return readMetric(m);
        }, m.prop);
      }

      beforeVisibilityBlock.push(() => {
        ctx.refreshWindowMetrics();
      });

      win.addEventListener('resize', e => {
        if (!realHidden() && !ctx.fullscreen?.isActiveSpoof()) {
          snapshot();
        }
        else if (isGeometrySpoofed()) {
          block(e);
        }
      }, true);

      if (win.visualViewport && typeof win.visualViewport.addEventListener === 'function') {
        win.visualViewport.addEventListener('resize', e => {
          if (isGeometrySpoofed()) {
            block(e);
          }
        }, true);
      }

      for (const proto of [WinProto, win]) {
        wrapOnEventSetter(proto, 'onresize', isGeometrySpoofed);
      }
    });
  }
}
