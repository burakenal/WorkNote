/* Giriş noktası: tema ve açılış. */
(function (WN, $) {
  'use strict';

  const THEMES = ['auto', 'light', 'dark'];
  const THEME_NAMES = { auto: 'sistem', light: 'açık', dark: 'koyu' };

  WN.theme = {
    current: () => localStorage.getItem('worknote.theme') ?? 'light', // kurumsal görünüm açık temadır
    apply() { document.documentElement.dataset.theme = WN.theme.current(); },
    next() {
      const theme = THEMES[(THEMES.indexOf(WN.theme.current()) + 1) % THEMES.length];
      localStorage.setItem('worknote.theme', theme);
      WN.theme.apply();
      WN.ui.toast(`Tema: ${THEME_NAMES[theme]}`);
    },
  };

  WN.theme.apply();
  window.addEventListener('unhandledrejection', (event) => WN.ui.reportError(event.reason));
  $(() => {
    WN.shell.bindGlobals();
    WN.start.resume();
  });
})(window.WN, window.jQuery);
