/* Giriş noktası. */
(function (WN, $) {
  'use strict';

  window.addEventListener('unhandledrejection', (event) => WN.ui.reportError(event.reason));
  $(() => {
    WN.shell.bindGlobals();
    WN.start.resume();
  });
})(window.WN, window.jQuery);
