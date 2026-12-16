/*
 * Güncelleme. Sayfa ağa bağlanamadığı için GitHub'a kendisi bakmaz; yeni sürümü WorkNote.cmd denetler ve indirir.
 *
 * - Eski sürüm uyarısı: bu tarayıcıda açılmış en yeni derleme hatırlanır. Güncellemeden önce açık kalan sekme ve başka
 *   yerdeki eski kopya bununla anlaşılır.
 * - "Yeni sürüme bak": worknote: bağlantısıyla WorkNote.cmd'yi çalıştırır. Tarayıcı, programın ne zaman bittiğini bildirmez;
 *   penceresi kapanınca odak sayfaya döner, sayfa o zaman yenilenir.
 */
(function (WN, $) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, iconButton, toast } = WN.ui;

  const NEWEST_KEY = 'worknote.newest';
  const IGNORED_KEY = 'worknote.newest.ignored'; // "eski yeni": bu ikili için uyarı bir kez kapatıldı

  const LINK = 'worknote:guncelle'; // WorkNote.cmd ilk açılışta kaydeder
  const PENDING_KEY = 'worknote.updating'; // güncelleme başlarken açık olan derleme; yenilenen sayfa sonucu bununla söyler
  const START_LIMIT = 4000; // ms; pencere bu sürede açılmadıysa bağlantı kurulmamış olabilir
  const SETTLE = 1500; // ms; tarayıcının izin penceresi kapanınca da odak kısa süre sayfaya döner
  const GIVE_UP = 3 * 60 * 1000; // ms; bundan sonra sayfaya dönmek güncellemeyle ilgili sayılmaz

  let $notice = null;
  let waiting = null;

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

  async function start() {
    if (!(await WN.shell.canLeave())) return;
    waiting?.abort();
    waiting = new AbortController();
    const { signal } = waiting;
    let reloading = null;
    const starting = setTimeout(() => toast(t('Güncelleme penceresi açılmadıysa WorkNote.cmd dosyasını bir kez çift tıklayarak çalıştırın. Düğme ondan sonra çalışır.'), 'error'), START_LIMIT);
    const ending = setTimeout(() => waiting.abort(), GIVE_UP);
    signal.addEventListener('abort', () => [starting, ending, reloading].forEach(clearTimeout));
    window.addEventListener('blur', () => { clearTimeout(starting); clearTimeout(reloading); }, { signal });
    window.addEventListener('focus', () => {
      clearTimeout(reloading);
      reloading = setTimeout(() => { sessionStorage.setItem(PENDING_KEY, WN.BUILT); window.location.reload(); }, SETTLE);
    }, { signal });
    toast(t('Tarayıcı sorarsa WorkNote\'un açılmasına izin verin. Güncelleme bitince sayfa yenilenir.'));
    window.location.href = LINK;
  }

  /** Güncellemeden sonra yenilenen sayfa sonucu söyler. */
  function report() {
    const before = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    if (!before) return;
    toast(before === WN.BUILT ? t('Sürüm değişmedi. Güncelleme penceresi hâlâ açıksa bitince sayfayı yenileyin.') : t('WorkNote güncellendi.'));
  }

  function watch() {
    report();
    window.addEventListener('storage', (event) => { if (event.key === NEWEST_KEY) check(); });
    check();
  }

  WN.update = { watch, start };
})(window.WN, window.jQuery);
