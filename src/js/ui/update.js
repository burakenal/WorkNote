/*
 * Eski sürüm uyarısı. Sayfa ağa bağlanamadığı için GitHub'a kendisi bakmaz; yeni sürümü WorkNote.cmd denetler ve indirir.
 * Burada yalnızca bu tarayıcıda açılmış en yeni derleme hatırlanır. Güncellemeden önce açık kalan sekme ve başka yerdeki
 * eski kopya bununla anlaşılır.
 */
(function (WN, $) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, iconButton } = WN.ui;

  const NEWEST_KEY = 'worknote.newest';
  const IGNORED_KEY = 'worknote.newest.ignored'; // "eski yeni": bu ikili için uyarı bir kez kapatıldı

  let $notice = null;

  function check() {
    $notice?.remove();
    $notice = null;
    const newest = localStorage.getItem(NEWEST_KEY) ?? '';
    if (newest < WN.BUILT) localStorage.setItem(NEWEST_KEY, WN.BUILT); // açık öbür sekmeler storage olayıyla öğrenir
    const pair = `${WN.BUILT} ${newest}`;
    if (newest <= WN.BUILT || localStorage.getItem(IGNORED_KEY) === pair) return;

    $notice = el('div.notification.update', {}, icon('refresh'),
      el('div', {},
        el('strong', { text: t('Bu sekmede eski sürüm açık') }),
        el('p', { text: t('Buradaki sürüm {built}, en yenisi {newest} tarihli. Sayfayı yenileyin; değişmezse WorkNote.cmd ile açın.', { built: WN.formatDate(WN.BUILT), newest: WN.formatDate(newest) }) })),
      button(t('Yenile'), { small: true, click: () => window.location.reload() }), // kaydedilmemiş notta tarayıcı sorar
      iconButton(t('Kapat'), 'close', () => { localStorage.setItem(IGNORED_KEY, pair); check(); }));
    $('#toasts').prepend($notice);
  }

  function watch() {
    window.addEventListener('storage', (event) => { if (event.key === NEWEST_KEY) check(); });
    check();
  }

  WN.update = { watch };
})(window.WN, window.jQuery);
