/* Ayarlar penceresi: genel, kasa, dosya taraması, yedekler. */
(function (WN, $) {
  'use strict';

  const { el, icon, button, field, select, toast, reportError, modal, confirm } = WN.ui;

  const LOCK_OPTIONS = [['1', '1 dakika'], ['5', '5 dakika'], ['10', '10 dakika'], ['15', '15 dakika'], ['30', '30 dakika'], ['0', 'Hiçbir zaman']];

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
    return [el('nav.settings-nav', { 'aria-label': 'Ayar bölümleri' }, $links), $scroll];
  }

  function open(ws) {
    const { repo } = ws;
    const hasVault = !!repo.vaultParams();
    const $name = el('input', { type: 'text', val: repo.setting('name'), maxlength: 80 });
    const logo = WN.logo.workspaceField(repo.setting('logo'));
    const $path = el('input', { type: 'text', val: repo.setting('rootPath'), placeholder: `C:\\...\\${ws.root.name}`, spellcheck: 'false' });
    const $autoLock = select(LOCK_OPTIONS, repo.setting('autoLockMinutes')).attr('id', 'auto-lock');
    const $ignored = el('textarea', { rows: 2, val: repo.setting('ignored'), spellcheck: 'false' });
    const $scan = el('div.setting-line');
    const $backups = el('div', {}, el('p.hint', { text: 'Yedekler okunuyor…' }));

    function renderScan() {
      const { scannedAt, folders, truncated } = ws.index;
      const count = Object.values(folders).reduce((sum, paths) => sum + paths.length, 0);
      $scan.empty().append(
        el('p.hint', {
          text: ws.scanning ? 'Dosya adları taranıyor…'
            : `${count.toLocaleString('tr-TR')} dosya adı aranabilir. Son tarama: ${scannedAt ? WN.formatDate(scannedAt) : 'yapılmadı'}.` +
              (truncated.length ? ` Çok büyük olduğu için bir kısmı atlanan: ${truncated.join(', ')}.` : ''),
        }),
        button('Yeniden tara', { icon: 'refresh', disabled: ws.scanning, click: rescan }));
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

    $(document).on('wn:index.settings', renderScan);
    renderScan();

    const dialog = modal({
      title: 'Ayarlar',
      wide: true,
      bodyClass: 'settings',
      body: layout([
        ['Genel', 'sliders',
          field('Çalışma alanı adı', $name),
          logo.$node,
          field('Klasörün tam yolu', $path, '"Yolu kopyala" düğmesi bunu kullanır. Dosya Gezgini\'nin adres çubuğundan kopyalayabilirsiniz.')],
        ['Şifre kasası', 'lock',
          line(el('label', { for: 'auto-lock', text: 'İşlem yapılmazsa kilitle' }), 'Süre dolunca ana parola yeniden sorulur. Sayfayı yenilemek kasayı kilitlemez; yeni sekmede parola yine sorulur.', $autoLock),
          hasVault ? [
            line(el('strong', { text: 'Ana parola' }), 'Bütün projelerdeki şifreler bu parolayla açılır.',
              button('Ana parolayı değiştir', { click: () => changePassword(ws) })),
            line(el('strong', { text: 'Parolayı unuttuysanız' }), 'Sıfırlamak bütün projelerin Bilgiler sekmesindeki kayıtları siler. Notlara ve dosyalara dokunmaz.',
              button('Kasayı sıfırla', { variant: 'danger', click: () => resetVault(ws, dialog) })),
          ] : el('p.hint', { text: 'Kasa henüz kurulmadı. Herhangi bir projenin Bilgiler sekmesinden kurabilirsiniz.' })],
        ['Dosya taraması', 'search',
          field('Yok sayılan klasörler', $ignored, 'Virgülle ayırın. Nokta veya $ ile başlayan klasörler her zaman atlanır.'),
          $scan],
        ['Yedekler', 'archive',
          el('p.hint', { text: 'Her kayıttan önce bir yedek alınır; iş ve günlük kaydı ekleyip güncellerken en çok yarım saatte bir. Son 20 yedek ve son 30 günün en yeni yedekleri saklanır.' }), $backups],
        ['Hakkında', 'info',
          el('p.hint', { text: `WorkNote ${WN.VERSION}. Verileriniz ${ws.root.name}\\${WN.Workspace.DATA_DIR}\\worknote.db dosyasında durur.` })],
      ]),
      submit: 'Kaydet',
      onSubmit: async () => {
        const ignoredChanged = $ignored.val() !== repo.setting('ignored');
        // Pencere açıkken yedek geri yüklenirse repo değişir; her zaman güncel olanı kullan.
        ws.repo.setSetting('name', $name.val().trim() || ws.root.name);
        ws.repo.setSetting('logo', logo.value());
        ws.repo.setSetting('rootPath', $path.val().trim().replace(/^"|"$/g, ''));
        ws.repo.setSetting('autoLockMinutes', $autoLock.val());
        ws.repo.setSetting('ignored', $ignored.val());
        await ws.save();
        WN.shell.identityChanged();
        if (ignoredChanged) rescan();
      },
      onClose: () => $(document).off('wn:index.settings'),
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
        button('Geri yükle', { small: true, click: () => restore(ws, backup, dialog) }))))
      : el('p.hint', { text: 'Henüz yedek yok.' }));
  }

  async function restore(ws, backup, dialog) {
    const accepted = await confirm({
      title: 'Yedek geri yüklensin mi?',
      text: `Tüm işler, günlük kayıtları, notlar, bilgi kayıtları, linkler ve ayarlar ${WN.formatDate(backup.date)} tarihindeki haline döner. Şu anki durum önce yedeklenir. Ana parola da o tarihteki parola olur.`,
      submit: 'Geri yükle',
    });
    if (!accepted) return;
    try {
      const saved = await ws.restore(backup);
      dialog.close();
      WN.shell.refresh();
      if (saved) toast('Yedek geri yüklendi.');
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
      title: 'Ana parolayı değiştir',
      body: [
        field('Şimdiki ana parola', $current),
        field('Yeni ana parola', $next, `En az ${WN.Vault.MIN_PASSWORD} karakter.`),
        field('Yeni ana parola (tekrar)', $repeat),
        el('p.hint', { text: 'Önceden alınmış yedekler eski parolayla açılmaya devam eder. Eski parola başkasının eline geçtiyse .worknote\\backups klasörünü de temizleyin.' }),
      ],
      submit: 'Parolayı değiştir',
      onSubmit: async () => {
        const problem = WN.Vault.validate($next.val(), $repeat.val());
        if (problem) throw new WN.UserError(problem);
        ws.repo.setVaultParams(await ws.vault.changePassword(ws.repo.vaultParams(), $current.val(), $next.val()));
        if (await ws.save()) toast('Ana parola değiştirildi.');
      },
    });
  }

  async function resetVault(ws, dialog) {
    const count = ws.repo.secretCount();
    const accepted = await confirm({
      title: 'Kasa sıfırlansın mı?',
      text: `Bütün projelerin Bilgiler sekmesindeki ${count} kayıt silinir ve yeni ana parola belirleyebilirsiniz. Bunu yalnızca ana parolayı unuttuysanız kullanın. Notlara ve dosyalara dokunulmaz.`,
      submit: `${count} kaydı sil ve sıfırla`,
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
