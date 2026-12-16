/* Ayarlar penceresi: genel, kasa, dosya taraması, yedekler. */
(function (WN, $) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, field, select, toast, reportError, modal, confirm } = WN.ui;

  const LOCK_OPTIONS = [...[1, 5, 10, 15, 30].map((count) => [String(count), t('{count} dakika', { count })]), ['0', t('Hiçbir zaman')]];

  /** Solda ad ve açıklama, sağda tek bir denetim. */
  const line = (title, text, $control) => el('div.setting-line', {}, el('div', {}, title, el('p.hint', { text })), $control);

  /** Bölümler tek sayfada durur; soldaki menü kaydırır ve görünen bölümü işaretler. */
  function layout(sections) {
    const $sections = sections.map(([title, , ...content]) => el('section', {}, el('h3', { text: title }), content));
    const $scroll = el('div.settings-sections', {}, $sections);
    const $links = sections.map(([title, iconName], index) => el('button', {
      type: 'button', on: { click: () => { $scroll[0].scrollTop = $sections[index][0].offsetTop - $scroll[0].offsetTop; mark(index); } },
    }, icon(iconName), title));
    const mark = (index) => $links.forEach(($link, position) => $link.attr('aria-current', position === index ? 'true' : null));
    $scroll.on('scroll', () => {
      const { scrollTop, offsetTop } = $scroll[0];
      mark(Math.max($sections.filter(($section) => $section[0].offsetTop - offsetTop <= scrollTop + 60).length - 1, 0));
    });
    mark(0);
    return [el('nav.settings-nav', { 'aria-label': t('Ayar bölümleri') }, $links), $scroll];
  }

  function open(ws) {
    const { repo } = ws;
    const hasVault = !!repo.vaultParams();
    const $name = el('input', { type: 'text', val: repo.setting('name'), maxlength: 80 });
    const logo = WN.logo.workspaceField(repo.setting('logo'));
    const $path = el('input', { type: 'text', val: repo.setting('rootPath'), placeholder: `C:\\...\\${ws.root.name}`, spellcheck: 'false' });
    const $autoLock = select(LOCK_OPTIONS, repo.setting('autoLockMinutes')).attr('id', 'auto-lock');
    const $language = select(WN.languages, WN.language);
    const $ignored = el('textarea', { rows: 2, val: repo.setting('ignored'), spellcheck: 'false' });
    const $branch = el('input', { type: 'text', val: repo.setting('branchFormat'), maxlength: 120, spellcheck: 'false' });
    const $commit = el('input', { type: 'text', val: repo.setting('commitFormat'), maxlength: 120, spellcheck: 'false' });
    const $scan = el('div.setting-line');
    const $backups = el('div', {}, el('p.hint', { text: t('Yedekler okunuyor…') }));

    function renderScan() {
      const { scannedAt, folders, truncated } = ws.index;
      const count = Object.values(folders).reduce((sum, paths) => sum + paths.length, 0);
      const result = [
        scannedAt ? t('{count} dosya adı aranabilir. Son tarama: {date}.', { count, date: WN.formatDate(scannedAt) }) : t('{count} dosya adı aranabilir. Tarama yapılmadı.', { count }),
        truncated.length > 0 && t('Çok büyük olduğu için bir kısmı atlanan: {names}.', { names: truncated.join(', ') }),
      ];
      $scan.empty().append(
        el('p.hint', { text: ws.scanning ? t('Dosya adları taranıyor…') : result.filter(Boolean).join(' ') }),
        button(t('Yeniden tara'), { icon: 'refresh', disabled: ws.scanning, click: rescan }));
    }

    async function rescan() {
      try {
        const { changed } = await ws.syncFolders();
        if (changed) await ws.save();
        WN.shell.renderSidebar();
        await ws.scan();
      } catch (error) {
        WN.shell.scanFailed(error);
      }
    }

    /** Biçim alanı; altında yazdıkça değişen örnek durur. Boş bırakılan alan ilk biçimine döner. */
    function formatField(name, $input, kind) {
      const $field = field(name, $input, ' ');
      const draw = () => $field.find('.form-text').text(t('Örnek: {example}', {
        example: WN.naming[kind]($input.val().trim() || WN.naming.formats[kind], { title: t('Giriş ekranı açılmıyor'), ticket: '1432' }),
      }));
      $input.attr('placeholder', WN.naming.formats[kind]).on('input', draw);
      draw();
      return $field;
    }

    function typedFormat($input, kind) {
      const format = $input.val().trim() || WN.naming.formats[kind];
      if (!WN.naming.isFormat(format)) throw new WN.UserError(t('Dal adı ve commit başlığı biçiminde {no} ya da {başlık} geçmeli.'));
      return format;
    }

    $(document).on('wn:index.settings', renderScan);
    renderScan();

    const dialog = modal({
      title: t('Ayarlar'),
      wide: true,
      bodyClass: 'settings',
      body: layout([
        [t('Genel'), 'sliders',
          field(t('Çalışma alanı adı'), $name),
          logo.$node,
          field(t('Dil (Language)'), $language, t('Bu tarayıcıda geçerlidir. Yazdığınız kayıtlar çevrilmez.')),
          field(t('Klasörün tam yolu'), $path, t('"Yolu kopyala" düğmesi bunu kullanır. Dosya Gezgini\'nin adres çubuğundan kopyalayabilirsiniz.'))],
        [t('İşler'), 'task',
          el('p.hint', { text: t('İşten kopyalanan adların biçimi. {no} talep numarasıyla, {başlık} işin adıyla dolar; numarası olmayan işte yalnızca ad kalır.') }),
          formatField(t('Dal adı'), $branch, 'branch'),
          formatField(t('Commit başlığı'), $commit, 'commit')],
        [t('Şifre kasası'), 'lock',
          line(el('label', { for: 'auto-lock', text: t('İşlem yapılmazsa kilitle') }), t('Süre dolunca ana parola yeniden sorulur. Sayfayı yenilemek kasayı kilitlemez; yeni sekmede parola yine sorulur.'), $autoLock),
          hasVault ? [
            line(el('strong', { text: t('Ana parola') }), t('Bütün projelerdeki şifreler bu parolayla açılır.'),
              button(t('Ana parolayı değiştir'), { click: () => changePassword(ws) })),
            line(el('strong', { text: t('Parolayı unuttuysanız') }), t('Sıfırlamak bütün projelerin Bilgiler sekmesindeki kayıtları siler. Notlara ve dosyalara dokunmaz.'),
              button(t('Kasayı sıfırla'), { variant: 'danger', click: () => resetVault(ws, dialog) })),
          ] : el('p.hint', { text: t('Kasa henüz kurulmadı. Herhangi bir projenin Bilgiler sekmesinden kurabilirsiniz.') })],
        [t('Dosya taraması'), 'search',
          field(t('Yok sayılan klasörler'), $ignored, t('Virgülle ayırın. Nokta veya $ ile başlayan klasörler her zaman atlanır.')),
          $scan],
        [t('Yedekler'), 'archive',
          el('p.hint', { text: t('Her kayıttan önce bir yedek alınır; iş ve günlük kaydı ekleyip güncellerken en çok yarım saatte bir. Son 20 yedek ve son 30 günün en yeni yedekleri saklanır.') }), $backups],
        [t('Hakkında'), 'info',
          el('p.hint', { text: t('WorkNote {version}, {date} tarihli. Verileriniz {path} dosyasında durur.', { version: WN.VERSION, date: WN.formatDate(WN.BUILT), path: `${ws.root.name}\\${WN.Workspace.DATA_DIR}\\worknote.db` }) }),
          line(el('strong', { text: t('Güncelleme') }), t('GitHub\'daki son sürüme WorkNote.cmd bakar; düğme onu çalıştırır, bitince sayfa yenilenir. Bunun için WorkNote\'u önce bir kez WorkNote.cmd ile açın. Dosya size gönderildiyse yenisini gönderenden isteyin.'),
            button(t('Yeni sürüme bak'), { icon: 'refresh', click: () => WN.update.start().catch(reportError) })),
          WN.update.setting()],
      ]),
      submit: t('Kaydet'),
      onSubmit: async () => {
        const formats = { branchFormat: typedFormat($branch, 'branch'), commitFormat: typedFormat($commit, 'commit') };
        const ignoredChanged = $ignored.val() !== repo.setting('ignored');
        // Pencere açıkken yedek geri yüklenirse repo değişir; her zaman güncel olanı kullan.
        ws.repo.setSetting('name', $name.val().trim() || ws.root.name);
        ws.repo.setSetting('logo', logo.value());
        ws.repo.setSetting('rootPath', $path.val().trim().replace(/^"|"$/g, ''));
        ws.repo.setSetting('autoLockMinutes', $autoLock.val());
        ws.repo.setSetting('ignored', $ignored.val());
        for (const [key, format] of Object.entries(formats)) ws.repo.setSetting(key, format);
        await ws.save();
        WN.shell.identityChanged();
        const rescanned = ignoredChanged ? rescan() : null;
        if ($language.val() !== WN.language) {
          await rescanned; // sayfa yenilenince yarım kalan tarama kaybolurdu
          await WN.shell.changeLanguage($language.val());
        }
      },
      onClose: () => $(document).off('.settings'),
    });

    renderBackups(ws, $backups, dialog);
  }

  async function renderBackups(ws, $host, dialog) {
    let backups;
    try {
      backups = await ws.backups();
    } catch (error) {
      $host.empty().append(el('p.form-error', { text: WN.errorText(error) }));
      return;
    }
    $host.empty().append(backups.length
      ? el('ul.backup-list', {}, backups.map((backup) => el('li', {},
        el('span', { text: WN.formatDate(backup.date) }), el('small', { text: WN.formatSize(backup.size) }), el('span.spacer'),
        button(t('Geri yükle'), { small: true, click: () => restore(ws, backup, dialog) }))))
      : el('p.hint', { text: t('Henüz yedek yok.') }));
  }

  async function restore(ws, backup, dialog) {
    const accepted = await confirm({
      title: t('Yedek geri yüklensin mi?'),
      text: t('Tüm işler, günlük kayıtları, notlar, bilgi kayıtları, linkler ve ayarlar {date} tarihindeki haline döner. Şu anki durum önce yedeklenir. Ana parola da o tarihteki parola olur.', { date: WN.formatDate(backup.date) }),
      submit: t('Geri yükle'),
    });
    if (!accepted) return;
    try {
      const saved = await ws.restore(backup);
      dialog.close();
      WN.shell.refresh();
      if (saved) toast(t('Yedek geri yüklendi.'));
    } catch (error) {
      reportError(error);
    }
  }

  function changePassword(ws) {
    const input = (autocomplete) => el('input', { type: 'password', autocomplete });
    const $current = input('off');
    const $next = input('new-password');
    const $repeat = input('new-password');
    modal({
      title: t('Ana parolayı değiştir'),
      body: [
        field(t('Şimdiki ana parola'), $current),
        field(t('Yeni ana parola'), $next, t('En az {count} karakter.', { count: WN.Vault.MIN_PASSWORD })),
        field(t('Yeni ana parola (tekrar)'), $repeat),
        el('p.hint', { text: t('Önceden alınmış yedekler eski parolayla açılmaya devam eder. Eski parola başkasının eline geçtiyse .worknote\\backups klasörünü de temizleyin.') }),
      ],
      submit: t('Parolayı değiştir'),
      onSubmit: async () => {
        const problem = WN.Vault.validate($next.val(), $repeat.val());
        if (problem) throw new WN.UserError(problem);
        ws.repo.setVaultParams(await ws.vault.changePassword(ws.repo.vaultParams(), $current.val(), $next.val()));
        if (await ws.save()) toast(t('Ana parola değiştirildi.'));
      },
    });
  }

  async function resetVault(ws, dialog) {
    const count = ws.repo.secretCount();
    const accepted = await confirm({
      title: t('Kasa sıfırlansın mı?'),
      text: t('Bütün projelerin Bilgiler sekmesindeki {count} kayıt silinir ve yeni ana parola belirleyebilirsiniz. Bunu yalnızca ana parolayı unuttuysanız kullanın. Notlara ve dosyalara dokunulmaz.', { count }),
      submit: t('{count} kaydı sil ve sıfırla', { count }),
    });
    if (!accepted) return;
    ws.repo.resetVault();
    ws.vault.lock();
    dialog.close();
    await ws.save();
    WN.shell.refresh();
  }

  WN.settings = { open };
})(window.WN, window.jQuery);
