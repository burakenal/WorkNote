/*
 * Güncelleme. Sayfa ağa bağlanamadığı için GitHub'a kendisi bakmaz; yeni sürümü WorkNote.cmd indirir, onun kurduğu
 * zamanlanmış görev de yarım saatte bir GitHub'a bakar. Sayfa sonucu WorkNote'un klasöründen okur.
 *
 * - Yeni sürüm uyarısı: klasör Ayarlar'dan bir kez seçilirse GitHub'da bekleyen sürüm burada görünür.
 * - Eski sürüm uyarısı: bu tarayıcıda açılmış ya da klasöre inmiş en yeni derleme hatırlanır. Güncellemeden önce açık
 *   kalan sekme ve başka yerdeki eski kopya bununla anlaşılır.
 * - Güncelle: worknote: bağlantısıyla WorkNote.cmd'yi çalıştırır. Tarayıcı, programın ne zaman bittiğini bildirmez. Klasör
 *   seçilmişse yeni dosya inince, seçilmemişse pencere kapanıp odak sayfaya dönünce sayfa yenilenir.
 */
(function (WN, $) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, iconButton, toast, reportError } = WN.ui;

  const PAGE = ['dist', 'WorkNote.html'];
  const LINK = 'worknote:guncelle'; // WorkNote.cmd ilk açılışta kaydeder
  const NEWEST_KEY = 'worknote.newest';
  const IGNORED_KEY = 'worknote.newest.ignored'; // "eski yeni": bu ikili için uyarı bir kez kapatıldı
  const INCOMING_KEY = 'worknote.incoming.ignored'; // uyarısı kapatılan commit; daha yenisi gelince uyarı döner
  const ASKED_KEY = 'worknote.home.asked'; // izin hatırlatması bu sekmede kapatıldı
  const PENDING_KEY = 'worknote.updating'; // güncelleme başlarken açık olan derleme; yenilenen sayfa sonucu bununla söyler
  const LOOK_EVERY = 5 * 60 * 1000; // ms
  const START_LIMIT = 4000; // ms; pencere bu sürede açılmadıysa bağlantı kurulmamış olabilir
  const SETTLE = 1500; // ms; tarayıcının izin penceresi kapanınca da odak kısa süre sayfaya döner
  const GIVE_UP = 3 * 60 * 1000; // ms; bundan sonra sayfaya dönmek güncellemeyle ilgili sayılmaz
  const TITLES = 3;

  let home = { state: 'none' };
  let looking = null;
  let $notice = null;
  let shown = null;
  let waiting = null;

  const newest = () => localStorage.getItem(NEWEST_KEY) ?? '';

  /** Klasördeki sayfanın derleme zamanı. Dosyanın başında yazar, tamamı okunmaz. */
  async function builtIn(handle) {
    const file = await (await WN.files.fileAt(handle, PAGE)).getFile();
    return /<meta name="worknote-build" content="([^"]+)">/.exec(await file.slice(0, 8192).text())?.[1] ?? '';
  }

  // ---- WorkNote'un klasörü
  async function readHome() {
    const handle = await WN.homeFolder.get();
    if (!handle) return { state: 'none' };
    if (!(await WN.files.hasPermission(handle, 'read'))) return { state: 'waiting', handle };
    const git = await WN.git.gitDirectory(handle);
    const [built, fetched, incoming] = await Promise.all([builtIn(handle), WN.git.fetched(git), WN.git.incoming(git, PAGE)]);
    return { state: 'ready', handle, built, fetched, incoming };
  }

  function look() {
    looking ??= readHome().catch((error) => {
      console.warn('Yeni sürüm denetlenemedi:', error);
      return { state: 'failed' };
    }).then((found) => {
      home = found;
      if (found.built > newest()) localStorage.setItem(NEWEST_KEY, found.built);
      draw();
      $(document).trigger('wn:home');
    }).finally(() => { looking = null; });
    return looking;
  }

  /** Seçim ya da izin değişince: süren denetim eski durumu okumuş olabilir, bitmesi beklenip yeniden bakılır. */
  async function lookAgain() {
    await looking;
    await look();
  }

  async function choose() {
    const handle = await WN.files.pickDirectory({ id: 'worknote-home', mode: 'read' });
    if (!handle) return;
    const { optional, fileAt } = WN.files;
    if (!(await WN.git.gitDirectory(handle)) || !(await optional(fileAt(handle, PAGE)))) {
      throw new WN.UserError(t('Bu klasörde WorkNote\'un GitHub kopyası yok. WorkNote.cmd dosyasının bulunduğu klasörü seçin.'));
    }
    await WN.homeFolder.set(handle);
    await lookAgain();
  }

  const allow = () => WN.files.ensurePermission(home.handle, 'read').then(lookAgain).catch(reportError);

  /** Ayarlar'daki satır; pencere kapanırken ".settings" olayları kaldırılır. */
  function setting() {
    const $line = el('div.setting-line');
    let drawn = null;
    const pick = (label) => button(label, { icon: 'folder', click: () => choose().catch(reportError) });
    const open = ({ fetched }) => {
      if (!fetched) return t('Açık, ama GitHub\'a henüz bakılmadı. WorkNote.cmd dosyasını bir kez çift tıklayın.');
      const date = WN.formatRelative(fetched.at);
      return fetched.reached ? t('Açık. GitHub\'a son bakış: {date}. Bilgisayar açıkken ve prizdeyken yarım saatte bir bakılır.', { date })
        : t('Açık, ama son denemede GitHub\'a ulaşılamadı: {date}.', { date });
    };
    const render = () => {
      // Aynı bilgi yeniden çizilmez: pencereye dönerken basılan düğme tıklamanın ortasında değişmesin.
      const signature = JSON.stringify([home.state, home.fetched]);
      if (signature === drawn) return;
      drawn = signature;
      const [text, $button] = {
        none: () => [t('Yeni sürüm gelince sayfada haber verir. Bunun için WorkNote.cmd dosyasının bulunduğu klasörü seçin; klasör yalnızca okunur.'), pick(t('Klasör seç'))],
        failed: () => [t('WorkNote\'un klasörü okunamadı. Taşındıysa yeniden seçin.'), pick(t('Klasör seç'))],
        waiting: () => [t('Tarayıcı bu klasör için yeniden izin istiyor.'), button(t('İzin ver'), { click: allow })],
        ready: () => [open(home), button(t('Uyarıyı kapat'), { click: () => WN.homeFolder.clear().then(lookAgain).catch(reportError) })],
      }[home.state]();
      $line.empty().append(el('div', {}, el('strong', { text: t('Yeni sürüm uyarısı') }), el('p.hint', { text })), $button);
    };
    render();
    $(document).on('wn:home.settings', render);
    look();
    return $line;
  }

  // ---- Uyarı. Aynı anda biri görünür: önce yenilemek yeten, sonra indirilecek sürüm, en son izin.
  function current() {
    const pair = `${WN.BUILT} ${newest()}`;
    if (newest() > WN.BUILT && localStorage.getItem(IGNORED_KEY) !== pair) {
      return {
        key: pair,
        title: t('Bu sekmede eski sürüm açık'),
        content: el('p', { text: t('Buradaki sürüm {built}, en yenisi {newest} tarihli. Sayfayı yenileyin; değişmezse WorkNote.cmd ile açın.', { built: WN.formatDate(WN.BUILT), newest: WN.formatDate(newest()) }) }),
        action: button(t('Yenile'), { small: true, click: () => window.location.reload() }), // kaydedilmemiş notta tarayıcı sorar
        dismiss: () => localStorage.setItem(IGNORED_KEY, pair),
      };
    }
    const { incoming } = home;
    if (incoming && localStorage.getItem(INCOMING_KEY) !== incoming.hash) {
      const rest = incoming.titles.length - TITLES;
      return {
        key: incoming.hash,
        title: t('Yeni sürüm var'),
        content: el('ul', {}, incoming.titles.slice(0, TITLES).map((text) => el('li', { text })),
          rest > 0 && el('li', { text: t('{count} değişiklik daha', { count: rest }) })),
        action: button(t('Güncelle'), { small: true, variant: 'primary', click: () => start().catch(reportError) }),
        dismiss: () => localStorage.setItem(INCOMING_KEY, incoming.hash),
      };
    }
    // Açılış ekranında sorulmaz: çalışma alanına verilen izin çoğu zaman bu klasörü de kapsar.
    if (home.state === 'waiting' && $('.shell').length && !sessionStorage.getItem(ASKED_KEY)) {
      return {
        key: 'waiting',
        title: t('Yeni sürüm uyarısı durdu'),
        content: el('p', { text: t('Tarayıcı, WorkNote\'un klasörünü okumak için yeniden izin istiyor.') }),
        action: button(t('İzin ver'), { small: true, click: allow }),
        dismiss: () => sessionStorage.setItem(ASKED_KEY, '1'),
      };
    }
    return null;
  }

  function draw() {
    const notice = current();
    if ((notice?.key ?? null) === shown) return; // yerinde duran uyarı yeniden çizilmez, ekran okuyucu yeniden okumaz
    shown = notice?.key ?? null;
    $notice?.remove();
    $notice = notice && el('div.notification.update', {}, icon('refresh'),
      el('div', {}, el('strong', { text: notice.title }), notice.content), notice.action,
      iconButton(t('Kapat'), 'close', () => { notice.dismiss(); draw(); }));
    if ($notice) $('#toasts').prepend($notice);
  }

  // ---- WorkNote.cmd'yi çalıştırma
  async function start() {
    if (!(await WN.shell.canLeave())) return;
    waiting?.abort();
    waiting = new AbortController();
    const { signal } = waiting;
    const folder = home.state === 'ready' ? home.handle : null;
    const arrived = async () => (await builtIn(folder).catch(() => '')) > WN.BUILT; // dosya o sırada değiştiriliyor olabilir
    const reload = () => { waiting.abort(); sessionStorage.setItem(PENDING_KEY, WN.BUILT); window.location.reload(); };

    let returning = null;
    const starting = setTimeout(() => toast(t('Güncelleme penceresi açılmadıysa WorkNote.cmd dosyasını bir kez çift tıklayarak çalıştırın. Düğme ondan sonra çalışır.'), 'error'), START_LIMIT);
    const polling = folder && setInterval(async () => { if (await arrived() && !signal.aborted) reload(); }, SETTLE);
    const ending = setTimeout(() => waiting.abort(), GIVE_UP);
    signal.addEventListener('abort', () => { [starting, ending, returning].forEach(clearTimeout); clearInterval(polling); });
    window.addEventListener('blur', () => { clearTimeout(starting); clearTimeout(returning); }, { signal });
    window.addEventListener('focus', () => {
      clearTimeout(returning);
      returning = setTimeout(() => (folder ? toast(t('Yeni sürüm henüz inmedi. İnince sayfa kendiliğinden yenilenir.')) : reload()), SETTLE * 2);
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
    if (newest() < WN.BUILT) localStorage.setItem(NEWEST_KEY, WN.BUILT); // açık öbür sekmeler storage olayıyla öğrenir
    window.addEventListener('storage', (event) => { if (event.key === NEWEST_KEY) draw(); });
    $(document).on('wn:focus', look);
    setInterval(look, LOOK_EVERY);
    draw();
    look();
  }

  WN.update = { watch, look, start, setting };
})(window.WN, window.jQuery);
