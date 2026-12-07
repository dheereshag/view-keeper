{
  const INSTALLED = Symbol.for('__lwys_ctv_installed__');
  const REG = Symbol.for('__lwys_ctv_reg__');

  const alreadyInstalled = () => {
    try {
      const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
      return Boolean(desc && desc.get && desc.get[INSTALLED]);
    }
    catch (e) {
      return false;
    }
  };

  if (alreadyInstalled()) {
    delete globalThis[REG];
  }
  else {
    globalThis[REG] = {
      INSTALLED,
      patchers: []
    };
  }
}
