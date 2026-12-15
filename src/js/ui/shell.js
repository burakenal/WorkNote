/* Ana ekran: yan menü, üst çubuk, sekmeler, kasa kilidi ve kaydetme durumu. */
(function (WN, $) {
  'use strict';

  const { el, icon, button, iconButton, field, checkbox, select, status, empty, toast, reportError, modal, confirm } = WN.ui;

  const TABS = [['notes', 'Notlar', 'note'], ['secrets', 'Şifreler', 'key'], ['files', 'Dosyalar', 'folder']];
  const STATUSES = [['active', 'Aktif'], ['waiting', 'Beklemede'], ['done', 'Tamamlandı']];

  // Sayfa yenilenince kalınan yere dönülür; yeni açılışta özet sayfası gelir.
  const SESSION_KEY = 'worknote.session';

  let ws = null;
  let recent = null;
  let current = { projectId: null, tab: 'notes' }; // projectId null ise özet sayfası açıktır
  let leaveGuard = null;
  let showArchived = false;
  let filter = '';
  let lastActivity = Date.now();
  let askingConflict = false;
  let $brand, $sidebar, $main, $saveState, $lockButton;

  // ---- Kurulum
  function mount(workspace, recentRow) {
    ws = workspace;
    recent = recentRow;
    showArchived = false;
    filter = '';
    leaveGuard = null;
    lastActivity = Date.now();

    $brand = el('div.brand');
    $saveState = el('div.save-state', { role: 'status' });
    $lockButton = el('span');
    $sidebar = el('nav.sidebar', { 'aria-label': 'Projeler' });
    $main = el('main.main');

    const footButton = (label, iconName, click) => el('button.nav-item', { type: 'button', title: label, on: { click } }, icon(iconName), label);
    $('#app').empty().append(el('div.shell', {},
      el('div.side', {},
        $brand, $sidebar,
        el('div.side-foot', {},
          footButton('Çalışma alanını değiştir', 'swap', leaveWorkspace),
          footButton('Ayarlar', 'settings', () => WN.settings.open(ws)))),
      el('header.topbar', {},
        WN.search.create(ws),
        el('div.topbar-actions', {}, $saveState, $lockButton, iconButton('Tema', 'theme', WN.theme.next))),
      $main));

    ws.onState = renderSaveState;
    ws.onIndex = () => { renderCounts(); $(document).trigger('wn:index'); };
    renderBrand();
    renderSaveState(ws.state);
    renderLock();
    renderSidebar();

    const resumed = !!recent && sessionStorage.getItem(SESSION_KEY) === recent.id;
    const last = resumed ? ws.repo.project(recent.projectId) : null;
    if (recent) sessionStorage.setItem(SESSION_KEY, recent.id);
    show(last?.id ?? null, last ? recent.tab : 'notes');

    if (ws.indexStale) ws.scan().catch(scanFailed);
  }

  function renderBrand() {
    $brand.empty().append(WN.logo.mark(ws.repo.setting('logo')), el('div.brand-text', {},
      el('span', { text: 'WorkNote' }), el('small.workspace-name', { text: ws.repo.setting('name') })));
  }

  /** Çalışma alanının adı veya logosu değişince menüyü ve son çalışma alanları listesini günceller. */
  function identityChanged() {
    renderBrand();
    if (!recent) return;
    recent = { ...recent, name: ws.repo.setting('name'), logo: ws.repo.setting('logo') };
    WN.recents.update(recent).catch((error) => console.warn('Son çalışma alanı güncellenemedi:', error));
  }

  function scanFailed(error) {
    if (error.name !== 'AbortError') reportError(error);
  }

  async function leaveWorkspace() {
    if (!(await canLeave())) return;
    if (ws.busy && !(await ws.save())) return;
    unmount();
    await WN.start.render();
  }

  function unmount() {
    sessionStorage.removeItem(SESSION_KEY);
    ws.stopScan();
    ws.vault.lock();
    ws.onState = () => {};
    ws.onIndex = () => {};
    ws = null;
  }

  // ---- Kaydetme durumu
  function renderSaveState({ kind, at, error }) {
    $saveState.attr('data-kind', kind).empty();
    if (kind === 'saving') $saveState.text('Kaydediliyor…');
    else if (kind === 'saved') {
      if (at) $saveState.append(icon('check'), el('span', { text: `Kaydedildi ${WN.formatTime(at)}` }));
    } else {
      $saveState.append(icon('alert'), el('span', { text: 'Kaydedilemedi' }), button('Tekrar dene', { click: () => ws.save() }));
      if (error instanceof WN.ConflictError) resolveConflict();
      else reportError(error);
    }
  }

  function resolveConflict() {
    if (askingConflict) return;
    askingConflict = true;
    let choice = null;
    const dialog = modal({
      title: 'Veritabanı başka bir yerde değişti',
      body: [
        el('p', { text: 'Bu çalışma alanı başka bir sekmede veya bilgisayarda kaydedilmiş. Buradaki son değişikliğiniz henüz diske yazılmadı.' }),
        el('p', { text: 'Diskteki sürümü yüklerseniz buradaki değişiklik kaybolur. Kendi sürümünüzü yazarsanız diskteki sürüm önce yedeklenir.' }),
      ],
      extra: button('Diskteki sürümü yükle', { click: () => { choice = 'reload'; dialog.close(); } }),
      submit: 'Benim sürümümü yaz',
      variant: 'danger',
      cancel: 'Sonra karar ver',
      onSubmit: () => { choice = 'force'; },
      onClose: async () => {
        askingConflict = false;
        if (choice === 'force') await ws.save({ force: true });
        if (choice === 'reload') await reload();
      },
    });
  }

  async function reload() {
    try {
      await ws.reload();
      leaveGuard = null;
      refresh();
      toast('Diskteki sürüm yüklendi.');
    } catch (error) {
      reportError(error);
    }
  }

  async function checkOutside() {
    if (!ws || askingConflict || $('dialog[open]').length) return;
    try {
      if (!(await ws.changedOutside())) return;
      if (leaveGuard?.dirty()) toast('Veritabanı başka bir yerde değişti. Notunuzu kaydederken hangi sürümün kalacağı sorulacak.', 'error');
      else await reload();
    } catch (error) {
      console.warn('Dış değişiklik denetlenemedi:', error);
    }
  }

  // ---- Kasa kilidi
  function renderLock() {
    $lockButton.empty();
    if (!ws.repo.vaultParams()) return;
    $lockButton.append(ws.vault.unlocked
      ? button('Kasa açık', { icon: 'unlock', variant: 'open', title: 'Kasayı kilitle', click: () => lock() })
      : button('Kasa kilitli', { icon: 'lock', title: 'Kasayı aç', click: () => unlock() }));
  }

  function lock(message) {
    ws.vault.lock();
    $('dialog[data-secret]').each((_, dialog) => dialog.close());
    vaultChanged();
    if (message) toast(message);
  }

  function unlock() {
    const $password = el('input', { type: 'password', autocomplete: 'off' });
    modal({
      title: 'Kasayı aç',
      body: field('Ana parola', $password),
      submit: 'Aç',
      onSubmit: () => unlockWith($password.val()),
    });
  }

  async function unlockWith(password) {
    await ws.vault.unlock(ws.repo.vaultParams(), password);
    lastActivity = Date.now();
    vaultChanged();
  }

  function vaultChanged() {
    renderLock();
    if (current.projectId === null) renderHome();
    else if (current.tab === 'secrets') renderTab();
  }

  function enforceAutoLock() {
    if (!ws?.vault.unlocked) return;
    const minutes = Number(ws.repo.setting('autoLockMinutes'));
    if (Date.now() - lastActivity >= minutes * 60000) lock('Kasa, işlem yapılmadığı için kilitlendi.');
  }

  // ---- Proje listesi
  function renderSidebar() {
    const projects = ws.repo.projects();
    const words = WN.terms(filter);
    const archivedCount = projects.filter((project) => project.archived).length;
    const visible = projects.filter((project) =>
      (showArchived || !project.archived || project.id === current.projectId) &&
      words.every((word) => WN.fold(`${project.name} ${project.tags.join(' ')}`).includes(word)));

    const $filter = el('input', { type: 'search', placeholder: 'Proje veya etiket süz', 'aria-label': 'Projeleri süz', val: filter });
    $filter.on('input', () => {
      filter = $filter.val();
      renderSidebar();
      const input = $sidebar.find('input[type=search]')[0];
      input.focus();
      input.setSelectionRange(filter.length, filter.length);
    });

    const scroll = $sidebar.find('ul').scrollTop() ?? 0;
    $sidebar.empty().append(
      el('button.nav-item.home-link', {
        type: 'button', 'aria-current': current.projectId === null ? 'page' : null, on: { click: () => open(null) },
      }, icon('home'), 'Özet'),
      el('div.sidebar-head', {}, el('h2', { text: 'Projeler' }), el('span.spacer'), iconButton('Yeni proje', 'plus', newProject)),
      el('div.filter', {}, icon('search'), $filter),
      visible.length ? el('ul', {}, visible.map(projectItem)) : el('p.hint', { text: 'Eşleşen proje yok.' }),
      archivedCount ? el('button.link', {
        type: 'button', text: showArchived ? 'Arşivi gizle' : `Arşivi göster (${archivedCount})`,
        on: { click: () => { showArchived = !showArchived; renderSidebar(); } },
      }) : null);
    $sidebar.find('ul').scrollTop(scroll);
  }

  function projectItem(project) {
    const missing = ws.missing.has(project.id);
    const label = STATUSES.find(([key]) => key === project.status)[1];
    return el('li', {}, el('button.project', {
      type: 'button',
      'aria-current': project.id === current.projectId ? 'true' : null,
      title: missing ? 'Klasörü bulunamadı' : label,
      on: { click: () => open(project.id) },
    },
    project.folder === '' ? icon('note') : el(`span.dot.${project.status}`),
    el('span.project-name', { text: project.name }),
    missing && icon('alert'), !!project.pinned && icon('pin'), !!project.archived && el('small', { text: 'arşiv' })));
  }

  function newProject() {
    const $name = el('input', { type: 'text', maxlength: 120 });
    modal({
      title: 'Yeni proje',
      body: field('Proje adı', $name, 'Kök klasörde bu adla yeni bir klasör açılır.'),
      submit: 'Projeyi oluştur',
      onSubmit: async () => {
        const name = $name.val().trim();
        if (!name) throw new WN.UserError('Proje adını yazın.');
        if (!(await canLeave())) return;
        const id = await ws.createProjectFolder(name);
        await ws.save();
        renderSidebar();
        show(id, 'notes');
      },
    });
  }

  function editProject(project) {
    const missing = ws.missing.has(project.id);
    const isGeneral = project.folder === '';
    const taken = new Set(ws.repo.projects()
      .filter((other) => other.id !== project.id && !ws.repo.isEmpty(other.id)).map((other) => other.folder));
    const folders = ws.folders.filter((folder) => folder === project.folder || !taken.has(folder)).map((folder) => [folder, folder]);
    if (missing) folders.unshift([project.folder, `${project.folder} (bulunamadı)`]);

    const $name = el('input', { type: 'text', val: project.name, maxlength: 120 });
    const $status = select(STATUSES, project.status);
    const $tags = el('input', { type: 'text', val: project.tags.join(', ') });
    const $description = el('textarea', { rows: 3, val: project.description });
    const $folder = select(folders, project.folder);
    const pinned = checkbox('Listenin başına sabitle', project.pinned);
    const archived = checkbox('Arşivle (listede gizlenir, kayıtlar kalır)', project.archived);

    const dialog = modal({
      title: 'Projeyi düzenle',
      body: [
        field('Proje adı', $name),
        el('div.field-row', {}, field('Durum', $status), field('Etiketler', $tags, 'Virgülle ayırın.')),
        field('Açıklama', $description),
        !isGeneral && field('Klasör', $folder, 'Klasörün adını Windows\'ta değiştirdiyseniz yeni adı buradan seçin; notlar ve şifreler ona bağlanır.'),
        !isGeneral && pinned.$node, !isGeneral && archived.$node,
      ],
      extra: missing && button('Kayıtları sil', {
        variant: 'danger', icon: 'trash', click: async () => {
          const accepted = await confirm({
            title: 'Proje kayıtları silinsin mi?',
            text: `"${project.name}" projesinin tüm notları ve şifreleri silinir. Klasörü zaten diskte olmadığı için dosyalara dokunulmaz.`,
            submit: 'Kayıtları sil',
          });
          if (!accepted) return;
          dialog.close();
          leaveGuard = null;
          ws.repo.deleteProject(project.id);
          ws.missing.delete(project.id);
          await ws.save();
          renderSidebar();
          show(ws.repo.projects()[0].id, 'notes');
        },
      }),
      submit: 'Kaydet',
      onSubmit: async () => {
        const name = $name.val().trim();
        if (!name) throw new WN.UserError('Proje adı boş olamaz.');
        ws.repo.updateProject(project.id, {
          name,
          folder: isGeneral ? '' : $folder.val(),
          status: $status.val(),
          description: $description.val().trim(),
          tags: $tags.val().split(',').map((tag) => tag.trim()).filter(Boolean),
          pinned: pinned.$input.prop('checked'),
          archived: archived.$input.prop('checked'),
        });
        await ws.syncFolders();
        await ws.save();
        renderSidebar();
        renderHeader(ws.repo.project(project.id));
        if (current.tab === 'files') renderTab();
      },
    });
  }

  // ---- Gezinme
  /** Kaydedilmemiş düzenleme varsa sorar. true: devam edilebilir. */
  async function canLeave() {
    if (!leaveGuard?.dirty()) return true;
    const guard = leaveGuard;
    return new Promise((resolve) => {
      let result = false;
      const dialog = modal({
        title: 'Kaydedilmemiş not',
        body: el('p', { text: 'Açık notta kaydedilmemiş değişiklikler var.' }),
        extra: button('Kaydetmeden devam et', { click: () => { result = true; leaveGuard = null; dialog.close(); } }),
        submit: 'Kaydet ve devam et',
        onSubmit: async () => { await guard.save(); result = true; },
        onClose: () => resolve(result),
      });
    });
  }

  async function open(projectId, tab = current.tab, options = {}) {
    if (!(await canLeave())) return;
    show(projectId, tab, options);
  }

  function renderMain(options) {
    if (current.projectId === null) renderHome();
    else renderProject(options);
  }

  function renderHome() {
    const scroll = $main.find('.home').scrollTop() ?? 0;
    const $host = el('div.home');
    $main.empty().append($host);
    WN.views.home.render($host, {
      ws, newProject, statuses: STATUSES,
      isCurrent: () => document.contains($host[0]),
      rerender: renderHome,
    });
    $host.scrollTop(scroll);
  }

  function show(projectId, tab, options = {}) {
    leaveGuard = null;
    current = { projectId, tab };
    renderSidebar();
    renderMain(options);
    if (recent) {
      recent = { ...recent, projectId, tab };
      WN.recents.update(recent).catch((error) => console.warn('Son konum kaydedilemedi:', error));
    }
  }

  function refresh() {
    identityChanged();
    renderLock();
    if (!ws.repo.project(current.projectId)) current.projectId = null;
    renderSidebar();
    renderMain();
  }

  function renderProject(options) {
    $main.empty().append(
      el('header.project-head'),
      el('div.tabs', { role: 'tablist' }, TABS.map(([key, label, iconName]) => el('button.tab', {
        type: 'button', role: 'tab', id: `tab-${key}`, 'aria-controls': 'tab-panel',
        'aria-selected': String(key === current.tab), on: { click: () => open(current.projectId, key) },
      }, icon(iconName), label))),
      el('section.tab-panel', { id: 'tab-panel', role: 'tabpanel', 'aria-labelledby': `tab-${current.tab}` }));
    renderHeader(ws.repo.project(current.projectId));
    renderTab(options);
  }

  /** Sekmelerdeki kayıt sayıları. */
  function renderCounts() {
    const project = current.projectId === null ? null : ws.repo.project(current.projectId);
    if (!project) return;
    const files = ws.index.folders[project.folder]?.length ?? 0;
    const counts = { ...ws.repo.counts(project.id), files };
    for (const [key] of TABS) {
      const more = key === 'files' && ws.index.truncated.includes(project.folder) ? '+' : '';
      $main.find(`#tab-${key}`).attr('data-count', counts[key] ? `${counts[key].toLocaleString('tr-TR')}${more}` : null);
    }
  }

  function renderHeader(project) {
    if (!project || project.id !== current.projectId) return;
    const missing = ws.missing.has(project.id);
    const label = STATUSES.find(([key]) => key === project.status)[1];
    $main.find('.project-head').empty().append(
      el('div.project-title', {},
        el('div.project-identity', {},
          el('h1', { text: project.name }),
          project.folder !== '' && status(project.status, label),
          project.tags.map((tag) => el('span.tag', { text: tag }))),
        button('Düzenle', { icon: 'edit', click: () => editProject(ws.repo.project(project.id)) })),
      project.description && el('p.project-description', { text: project.description }),
      missing && el('p.notice', {}, icon('alert'),
        el('span', { text: `"${project.folder}" klasörü bulunamadı. Adı değiştiyse Düzenle'den yeni klasörü seçin.` })));
  }

  /** Sekme içeriğini yeniden çizer. Görünümler eşzamansız işten sonra isCurrent() ile hâlâ ekranda olduklarını denetler. */
  function renderTab(options = {}) {
    const project = ws.repo.project(current.projectId);
    const $host = el('div.view');
    $main.find('.tab-panel').empty().append($host);
    renderCounts();
    WN.views[current.tab].render($host, {
      ws, project, options,
      isCurrent: () => document.contains($host[0]),
      guard: (guard) => { leaveGuard = guard; },
      recount: renderCounts,
      rerender: renderTab,
    });
  }

  // ---- Genel olaylar (tek sefer bağlanır)
  function bindGlobals() {
    $(document).on('pointerdown keydown wheel', () => { lastActivity = Date.now(); });
    $(document).on('keydown', (event) => {
      if (!ws || !(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === 'k') { event.preventDefault(); $('#global-search').trigger('focus').trigger('select'); }
      if (key === 's') {
        event.preventDefault();
        if (leaveGuard?.dirty() && !$('dialog[open]').length) leaveGuard.save().catch(reportError);
      }
    });
    $(window).on('focus', checkOutside);
    $(document).on('visibilitychange', enforceAutoLock);
    setInterval(enforceAutoLock, 5000);
    window.addEventListener('beforeunload', (event) => {
      if (ws && (ws.busy || leaveGuard?.dirty())) event.preventDefault();
    });
  }

  WN.views = {};
  WN.shell = { mount, open, refresh, bindGlobals, unlock, unlockWith, vaultChanged, identityChanged, renderSidebar, scanFailed, empty };
})(window.WN, window.jQuery);
