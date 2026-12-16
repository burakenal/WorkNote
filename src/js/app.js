/* Giriş noktası. */
(function (WN, $) {
  'use strict';

  window.addEventListener('unhandledrejection', (event) => WN.ui.reportError(event.reason));
  $(() => {
    WN.shell.bindGlobals();
    WN.start.resume();
    WN.update.watch();
  });
})(window.WN, window.jQuery);
