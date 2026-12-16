/* Ana ekran: yan menü, üst çubuk, sekmeler, kasa kilidi ve kaydetme durumu. */
(function (WN, $) {
  'use strict';

  const { el, icon, button, iconButton, field, checkbox, select, status, tile, hueOf, projectIcon, projectHue, toast, reportError, modal, confirm } = WN.ui;

  const TABS = [
    ['overview', 'Özet', 'home', 'red'], ['tasks', 'İşler', 'task', 'slate'], ['notes', 'Notlar', 'note', 'slate'], ['secrets', 'Şifreler', 'key', 'red'], ['files', 'Dosyalar', 'folder', 'gray'],
  ];
  const PAGES = { today: 'Bugün', journal: 'Günlük', overview: 'Özet' };
  const STATUSES = [
    ['planned', 'Planlandı'], ['active', 'Geliştirmede'], ['testing', 'Testte'], ['live', 'Canlıda'], ['waiting', 'Beklemede'], ['done', 'Tamamlandı'],
  ];

  // Sayfa yenilenince kalınan yere dönülür; yeni açılışta özet sayfası gelir.
  const POSITION_KEY = 'worknote.position';

  let ws = null;
  let recent = null;
  let current = { projectId: null, tab: 'overview' }; // projectId null ise tab'a göre Bugün, Günlük ya da Özet sayfası açıktır
  let shownDay = null; // ekrandaki "bugün"; uygulama gece açık kalırsa değişir
  let leaveGuard = null;
  let showArchived = false;
  let filter = '';
  let lastActivity = Date.now();
  let askingConflict = false;
  let $side, $brand, $sidebar, $topbar, $main, $saveState, $lockButton;

  const narrow = window.matchMedia('(max-width: 620px)'); // app.css'teki dar pencere sınırıyla aynı olmalı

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
    $lockButton = el('span.vault-lock');
    $sidebar = el('nav.sidebar', { 'aria-label': 'Projeler' });
    $main = el('main.main');

    const footButton = (label, iconName, click) => el('button.nav-item', { type: 'button', title: label, on: { click } }, icon(iconName), label);
    $side = el('div.side', { id: 'side' },
      el('div.side-head', {}, $brand, iconButton('Menüyü kapat', 'close', closeMenu)),
      $sidebar,
      el('div.side-foot', {},
        el('h2.nav-label', { text: 'Yönetim' }),
        footButton('Çalışma alanını değiştir', 'swap', leaveWorkspace),
        footButton('Ayarlar', 'settings', () => WN.settings.open(ws))));
    $topbar = el('header.topbar', {},
      iconButton('Menü', 'menu', null, { popovertarget: 'side' }).addClass('menu-button'),
      WN.search.create(ws),
      el('div.topbar-actions', {}, $saveState, $lockButton, iconButton('Yeni iş', 'task-add', () => newTask(), { title: 'Yeni iş (Ctrl+I)' }), iconButton('Tema', 'theme', WN.theme.next)));
    $('#app').empty().append(el('div.shell', {}, $side, $topbar, $main));
    bindMenu();

    ws.onState = renderSaveState;
    ws.onIndex = () => { renderCounts(); $(document).trigger('wn:index'); };
    renderBrand();
    renderSaveState(ws.state);
    renderLock();
    renderSidebar();

    const position = JSON.parse(sessionStorage.getItem(POSITION_KEY));
    const sameWorkspace = recent && position?.workspace === recent.id;
    const last = sameWorkspace ? ws.repo.project(position.projectId) : null;
    show(last?.id ?? null, last || (sameWorkspace && position.projectId === null) ? position.tab : 'overview');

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
    sessionStorage.removeItem(POSITION_KEY);
    ws.stopScan();
    ws.vault.lock();
    ws.onState = () => {};
    ws.onIndex = () => {};
    ws = null;
    document.title = 'WorkNote';
  }

  // ---- Dar pencerede menü
  /** Yan menü dar pencerede soldan açılan bir panele (popover) döner; geniş pencerede sayfanın sabit parçasıdır. */
  function fitMenu() {
    $side?.attr('popover', narrow.matches ? 'auto' : null);
  }

  function bindMenu() {
    // Menü açıkken arkadaki sayfa tıklanamaz ve odak menüde kalır. Kapanırken odak menü düğmesine
    // dönebilsin diye arka plan, kapanma bitmeden (beforetoggle) serbest bırakılır.
    $side.on('beforetoggle', (event) => { if (event.originalEvent.newState === 'closed') $topbar.add($main).prop('inert', false); });
    $side.on('toggle', (event) => {
      if (event.originalEvent.newState !== 'open' || !menuOpen()) return;
      $topbar.add($main).prop('inert', true);
      $sidebar.find('[aria-current]').trigger('focus');
    });
    fitMenu();
  }

  const menuOpen = () => $side[0].matches(':popover-open');

  function closeMenu() {
    if (menuOpen()) $side[0].hidePopover();
  }

  // ---- Kaydetme durumu
  function renderSaveState({ kind, at, error }) {
    $saveState.attr('data-kind', kind).empty();
    if (kind === 'saving') $saveState.text('Kaydediliyor…');
    else if (kind === 'saved') {
      if (at) $saveState.append(icon('check'), el('span', { text: `Kaydedildi ${WN.formatTime(at)}` }));
    } else {
      $saveState.append(icon('alert'), el('span', { text: 'Kaydedilemedi' }), button('Tekrar dene', { small: true, click: () => ws.save() }));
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
    if (current.projectId === null && current.tab === 'overview') renderPage();
    else if (current.tab === 'secrets') renderTab();
  }

  function enforceAutoLock() {
    if (!ws?.vault.unlocked) return;
    if (Date.now() - lastActivity >= ws.repo.autoLockLimit()) lock('Kasa, işlem yapılmadığı için kilitlendi.');
    else ws.vault.touch(lastActivity);
  }

  // ---- Proje listesi
  function renderSidebar() {
    const [general, ...projects] = ws.repo.projects(); // kök klasör her zaman ilk sıradadır
    const words = WN.terms(filter);
    const archivedCount = projects.filter((project) => project.archived).length;
    const visible = projects.filter((project) =>
      (showArchived || !project.archived || project.id === current.projectId) &&
      words.every((word) => WN.fold(`${project.name} ${project.tags.join(' ')}`).includes(word)));

    const $filter = el('input.form-control', { type: 'search', placeholder: 'Proje veya etiket süz', 'aria-label': 'Projeleri süz', val: filter });
    $filter.on('input', () => {
      filter = $filter.val();
      renderSidebar();
      const input = $sidebar.find('input[type=search]')[0];
      input.focus();
      input.setSelectionRange(filter.length, filter.length);
    });

    const pageItem = (tab, label, iconName, extra) => el(`button.nav-item.home-link.hue-${hueOf(iconName)}`, {
      type: 'button', 'aria-current': current.projectId === null && current.tab === tab ? 'page' : null, on: { click: () => open(null, tab) },
    }, icon(iconName), label, extra);

    shownDay = WN.dayKey();
    const scroll = $sidebar.find('.project-list').scrollTop() ?? 0;
    $sidebar.empty().append(
      el('h2.nav-label', { text: 'Çalışma alanı' }),
      pageItem('today', PAGES.today, 'today', dueCount()),
      pageItem('journal', PAGES.journal, 'journal'),
      pageItem('overview', PAGES.overview, 'home'),
      el('ul', {}, projectItem(general)),
      el('div.sidebar-head', {}, el('h2.nav-label', { text: 'Projeler' }), el('span.spacer'), iconButton('Yeni proje', 'plus', newProject)),
      el('div.filter', {}, icon('search'), $filter),
      visible.length ? el('ul.project-list', {}, visible.map(projectItem))
        : el('p.hint', { text: words.length ? 'Eşleşen proje yok.' : 'Henüz proje yok.' }),
      archivedCount ? el('button.link', {
        type: 'button', text: showArchived ? 'Arşivi gizle' : `Arşivi göster (${archivedCount})`,
        on: { click: () => { showArchived = !showArchived; renderSidebar(); } },
      }) : null);
    $sidebar.find('.project-list').scrollTop(scroll);
  }

  /** Geciken ve bugün bitmesi gereken iş sayısı. */
  function dueCount() {
    const due = ws.repo.openTasks().filter((task) => task.due && task.due <= shownDay);
    if (!due.length) return null;
    const late = due.filter((task) => WN.tasks.isLate(task, shownDay)).length;
    const text = [late && `${late} geciken`, due.length > late && `${due.length - late} bugün`].filter(Boolean).join(', ');
    return el(`span.nav-count${late ? '.late' : ''}`, { title: text }, el('span', { 'aria-hidden': 'true', text: String(due.length) }), el('span.visually-hidden', { text }));
  }

  function projectItem(project) {
    const missing = ws.missing.has(project.id);
    const label = STATUSES.find(([key]) => key === project.status)[1];
    return el('li', {}, el(`button.project.hue-${projectHue(project, missing)}${missing ? '.missing' : ''}`, {
      type: 'button',
      'aria-current': project.id === current.projectId ? 'true' : null,
      title: missing ? 'Klasörü bulunamadı' : label,
      on: { click: () => open(project.id) },
    },
    icon(projectIcon(project, missing)),
    el('span.project-name', { text: project.name }),
    !!project.pinned && icon('pin'), !!project.archived && el('small', { text: 'arşiv' })));
  }

  function newProject() {
    const $name = el('input', { type: 'text', maxlength: 120 });
    const source = WN.source.field();
    modal({
      title: 'Yeni proje',
      body: [field('Proje adı', $name, 'Kök klasörde bu adla yeni bir klasör açılır.'), source.$node],
      submit: 'Projeyi oluştur',
      onSubmit: async () => {
        const name = $name.val().trim();
        if (!name) throw new WN.UserError('Proje adını yazın.');
        if (!(await canLeave())) return;
        const id = await ws.createProjectFolder(name);
        await source.save(id);
        await ws.save();
        renderSidebar();
        show(id, 'overview');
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
    const source = WN.source.field(project.id);
    const pinned = checkbox('Listenin başına sabitle', project.pinned);
    const archived = checkbox('Arşivle (listede gizlenir, kayıtlar kalır)', project.archived);

    const dialog = modal({
      title: 'Projeyi düzenle',
      body: [
        field('Proje adı', $name),
        el('div.field-row', {}, field('Durum', $status), field('Etiketler', $tags, 'Virgülle ayırın.')),
        field('Açıklama', $description),
        !isGeneral && field('Klasör', $folder, 'Klasörün adını Windows\'ta değiştirdiyseniz yeni adı buradan seçin; kayıtlar ona bağlanır.'),
        source.$node,
        !isGeneral && pinned.$node, !isGeneral && archived.$node,
      ],
      extra: missing && button('Kayıtları sil', {
        variant: 'danger', icon: 'trash', click: async () => {
          const accepted = await confirm({
            title: 'Proje kayıtları silinsin mi?',
            text: `"${project.name}" projesinin tüm işleri, günlük ve yayın kayıtları, notları, şifreleri, linkleri, komutları ve ortamları silinir. Klasörü zaten diskte olmadığı için dosyalara dokunulmaz.`,
            submit: 'Kayıtları sil',
          });
          if (!accepted) return;
          dialog.close();
          leaveGuard = null;
          ws.repo.deleteProject(project.id);
          ws.missing.delete(project.id);
          WN.sources.clear(project.id).catch((error) => console.warn('Kaynak klasörü kaydı silinemedi:', error));
          await ws.save();
          renderSidebar();
          show(ws.repo.projects()[0].id, 'overview');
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
        await source.save(project.id);
        await ws.syncFolders();
        await ws.save();
        renderSidebar();
        renderHeader(ws.repo.project(project.id));
        renderTitle();
        if (current.tab === 'files' || current.tab === 'overview') renderTab();
      },
    });
  }

  // ---- İşler
  /** Her ekrandan iş ekler. Projedeyken o proje, değilse Genel seçilidir; Bugün sayfasındayken son tarih bugündür. */
  function newTask() {
    const onToday = current.projectId === null && current.tab === 'today';
    const task = { ...WN.tasks.blank(current.projectId ?? ws.repo.projects()[0].id), due: onToday ? WN.dayKey() : null };
    WN.tasks.edit(ws, task, {
      onDone: (saved) => {
        tasksChanged();
        toast(`İş eklendi: ${ws.repo.project(saved.project_id).name}`);
      },
    });
  }

  /** Menüdeki sayıyı ve iş gösteren ekranı yeniler; açık nota ve dosya gezintisine dokunmaz. */
  function tasksChanged() {
    renderSidebar();
    if (current.projectId === null && current.tab === 'journal') WN.views.journal.refresh();
    else if (current.projectId === null) renderPage();
    else if (current.tab === 'overview' || current.tab === 'tasks') renderTab();
    else renderCounts();
  }

  /** Gece yarısından sonra geciken ve bugünkü işler değişir. Yazı yazılırken ya da pencere açıkken beklenir. */
  function checkDay() {
    if (!ws || shownDay === WN.dayKey() || $('dialog[open]').length || $(document.activeElement).is('input, textarea, select')) return;
    tasksChanged();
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

  async function open(projectId, tab = 'overview', options = {}) {
    if (!(await canLeave())) return;
    show(projectId, tab, options);
  }

  function renderMain(options) {
    if (current.projectId === null) renderPage(options);
    else renderProject(options);
  }

  /** Projeden bağımsız sayfalar: Bugün, Günlük ve Özet. options yalnızca sayfa yeni açılırken verilir. */
  function renderPage(options) {
    const scroll = options ? 0 : $main.find('.home').scrollTop(); // yeni açılan sayfa baştan, yenilenen kaldığı yerden
    const $host = el('div.home');
    $main.empty().append($host);
    WN.views[current.tab === 'overview' ? 'home' : current.tab].render($host, {
      ws, newProject, options, statuses: STATUSES,
      isCurrent: () => document.contains($host[0]),
      rerender: () => renderPage(),
    });
    if (scroll) $host.scrollTop(scroll);
  }

  function show(projectId, tab, options = {}) {
    const from = document.activeElement?.closest('.tabs, .sidebar')?.className;
    leaveGuard = null;
    current = { projectId, tab };
    closeMenu();
    renderSidebar();
    renderMain(options);
    renderTitle();
    // Menü ve sekmeler yeniden çizilir; görünüm kendi alanına odaklanmadıysa klavye aynı yerden sürer.
    if (from && document.activeElement === document.body) $(`.${from} :is([aria-current], [aria-selected="true"])`).trigger('focus');
    if (recent) sessionStorage.setItem(POSITION_KEY, JSON.stringify({ workspace: recent.id, projectId, tab }));
  }

  /** Tarayıcı sekmesinin adı; birkaç WorkNote sekmesi açıkken ayırt edilir. */
  function renderTitle() {
    const name = current.projectId === null ? PAGES[current.tab] : ws.repo.project(current.projectId).name;
    document.title = `${name} · WorkNote`;
  }

  function refresh() {
    identityChanged();
    renderLock();
    if (current.projectId !== null && !ws.repo.project(current.projectId)) current = { projectId: null, tab: 'overview' };
    renderSidebar();
    renderMain();
    renderTitle();
  }

  function renderProject(options) {
    $main.empty().append(
      el('header.project-head'),
      el('div.tabs', { role: 'tablist' }, TABS.map(([key, label, iconName, hue]) => el(`button.tab.hue-${hue}`, {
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
    const stored = ws.repo.counts(project.id);
    const counts = { ...stored, tasks: stored.openTasks, files };
    for (const [key] of TABS) {
      const more = key === 'files' && ws.index.truncated.includes(project.folder) ? '+' : '';
      $main.find(`#tab-${key}`).attr('data-count', counts[key] ? `${counts[key].toLocaleString('tr-TR')}${more}` : null);
    }
  }

  function renderHeader(project) {
    if (!project || project.id !== current.projectId) return;
    const missing = ws.missing.has(project.id);
    const label = STATUSES.find(([key]) => key === project.status)[1];
    const hue = projectHue(project, missing);
    $main.find('.project-head').empty().append(
      el(`div.project-title.hue-${hue}`, {}, WN.visual.cover(project),
        tile(projectIcon(project, missing), hue),
        el('div.project-identity', {},
          el('div.project-line', {},
            el('h1', { text: project.name }),
            project.folder !== '' && status(project.status, label),
            project.tags.map((tag) => el('span.tag', { text: tag }))),
          project.description && el('p.project-description', { text: project.description })),
        button('Düzenle', { icon: 'edit', click: () => editProject(ws.repo.project(project.id)) }).addClass('project-edit')),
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
      // fold: Türkçe klavyede I tuşu "ı" üretir. Ctrl+Shift+I tarayıcınındır.
      if (WN.fold(key) === 'i' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        if (!$('dialog[open]').length) { closeMenu(); newTask(); }
      }
      if (key === 'k') { event.preventDefault(); closeMenu(); $('#global-search').trigger('focus').trigger('select'); }
      if (key === 's') {
        event.preventDefault();
        if (leaveGuard?.canSave() && !$('dialog[open]').length) leaveGuard.save().catch(reportError);
      }
    });
    $(window).on('focus', () => {
      checkDay();
      checkOutside();
      $(document).trigger('wn:focus'); // kaynak kodda bu arada commit yapılmış olabilir
    });
    narrow.addEventListener('change', fitMenu);
    $(document).on('visibilitychange', enforceAutoLock);
    $(window).on('pagehide', enforceAutoLock);
    setInterval(() => { enforceAutoLock(); checkDay(); }, 5000);
    window.addEventListener('beforeunload', (event) => {
      if (ws && (ws.busy || leaveGuard?.dirty())) event.preventDefault();
    });
  }

  WN.views = {};
  WN.shell = { mount, open, refresh, newTask, bindGlobals, unlock, unlockWith, vaultChanged, identityChanged, renderSidebar, scanFailed };
})(window.WN, window.jQuery);
