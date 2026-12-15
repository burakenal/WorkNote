/* Özet sayfası: toplamlar, haftalık kayıt grafiği, proje kartları ya da tablosu, durum dağılımı, dikkat isteyenler, son notlar. Veritabanına yazmaz. */
(function (WN, $) {
  'use strict';

  const { el, icon, button, iconButton, status, tile, projectIcon, projectHue, records, cardHead } = WN.ui;
  const { cover, hero, donut, meter } = WN.visual;

  const DAY = 86400000;
  const WEEKS = 12;
  const ROWS = 12;
  const LINKS = 3;
  const QUIET_DAYS = 90;
  const OLD_SECRET_DAYS = 365;
  const ONGOING = ['active', 'testing']; // uzun süre kayıt girilmemesi yalnızca bu durumlarda dikkat ister
  const SERIES = [['notes', 'Not'], ['secrets', 'Şifre']];

  // Sayfa her açıldığında sıfırlanmasın diye burada tutulan görünüm tercihleri
  let sort = { key: 'last', desc: true };
  let showAll = false;
  let chartAsTable = false;

  // Kart mı tablo mu, kişinin alışkanlığıdır; tarayıcıda kalır.
  const VIEW_KEY = 'worknote.projects';
  const tableChosen = () => localStorage.getItem(VIEW_KEY) === 'table';

  const number = (value) => value.toLocaleString('tr-TR');
  const go = (...target) => WN.shell.open(...target);
  const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] ?? 0), 0);

  /** Bu hafta dahil son 12 hafta, pazartesiden başlayarak. */
  function emptyWeeks(now) {
    return Array.from({ length: WEEKS }, (_, index) => {
      const start = WN.weekStart(now);
      start.setDate(start.getDate() - 7 * (WEEKS - 1 - index));
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      return { start, end, notes: 0, secrets: 0 };
    });
  }

  function render($host, context) {
    const { ws, newProject, isCurrent, rerender } = context;
    const now = new Date();
    const weeks = emptyWeeks(now);
    const data = ws.repo.overview({
      createdSince: weeks[0].start.toISOString(),
      oldBefore: new Date(now - OLD_SECRET_DAYS * DAY).toISOString(),
    });
    const byStart = new Map(weeks.map((week) => [week.start.getTime(), week]));
    for (const [key] of SERIES) {
      for (const created of data.created[key]) {
        const week = byStart.get(WN.weekStart(new Date(created)).getTime());
        if (week) week[key] += 1;
      }
    }
    const projects = data.projects.map((project) => ({ ...project, files: ws.index.folders[project.folder]?.length ?? null }));
    const general = projects.find((project) => project.folder === '') ?? projects[0];

    $host.append(
      hero({
        hue: 'red', art: 'desk', title: 'Özet', hint: el('p.hint', { text: WN.formatLongDay(now) }),
        line: el('p.hero-line', {}, `${WN.tasks.dueText(ws.repo.openTasks(), WN.dayKey(now))} `,
          el('button.link', { type: 'button', text: 'İşlere bak', on: { click: () => go(null, 'today') } })),
        actions: [
          button('Hızlı not', {
            icon: 'plus', variant: 'primary', title: `"${general.name}" altına yeni not`, click: () => go(general.id, 'notes', { create: true }),
          }),
          button('Yeni proje', { icon: 'folder-plus', click: newProject }),
        ],
      }),
      totals(context, projects, weeks.at(-1)),
      el('div.home-grid', {},
        el('div.home-main', {}, chart(weeks), projectList(context, projects)),
        el('div.home-side', {}, statusCard(context, projects), attention(ws, projects, data.oldSecrets, general, now), recentNotes(data.recentNotes), workspaceInfo(ws, isCurrent))));

    // Tarama bitince dosya sayıları değişir.
    $(document).off('wn:index.home').on('wn:index.home', () => {
      if (isCurrent()) rerender();
      else $(document).off('wn:index.home');
    });
  }

  // ---- Toplamlar
  function totals({ ws }, projects, thisWeek) {
    const folders = projects.filter((project) => project.folder !== '');
    const ongoing = folders.filter((project) => ONGOING.includes(project.status)).length;
    const done = sum(projects, 'doneTasks');
    const stat = (hue, label, iconName, value, detail) => el(`div.stat.hue-${hue}`, {},
      el('h2', { text: label }), icon(iconName), el('p.stat-value', { text: number(value) }), el('p.hint', { text: detail }));
    const spread = (key) => {
      const count = projects.filter((project) => project[key] > 0).length;
      const added = thisWeek[key] ? `, bu hafta ${number(thisWeek[key])} yeni` : '';
      return count ? `${number(count)} projede${added}` : 'Henüz kayıt yok';
    };

    return el('section.stats', { 'aria-label': 'Toplamlar' },
      stat('red', 'Proje', 'folder', folders.length, ongoing ? `${number(ongoing)} proje geliştirme ya da testte` : 'Süren proje yok'),
      stat('slate', 'Açık iş', 'task', sum(projects, 'tasks'), done ? `${number(done)} iş bitti` : 'Biten iş yok'),
      stat('slate', 'Not', 'note', sum(projects, 'notes'), spread('notes')),
      stat('red', 'Şifre kaydı', 'key', sum(projects, 'secrets'), spread('secrets')),
      stat('gray', 'Dosya', 'file-text', sum(projects, 'files'), ws.scanning ? 'Taranıyor…' : 'Adları aranabilir'));
  }

  // ---- Durum dağılımı
  function statusCard({ statuses }, projects) {
    const folders = projects.filter((project) => project.folder !== '');
    const parts = statuses.map(([key, label]) => ({ key, label, count: folders.filter((project) => project.status === key).length }))
      .filter((part) => part.count);
    return el('section.card', {}, cardHead('status', 'Proje durumları'),
      parts.length ? donut(parts, folders.length, 'proje') : el('p.card-empty', { text: 'Proje ekledikçe durumlarının dağılımı burada görünür.' }));
  }

  // ---- Haftalık grafik
  /** Eksen değerleri: en çok üç aralık, hep tam ve yuvarlak sayı. */
  function scale(max) {
    const rough = Math.max(1, max / 3);
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 5, 10].map((factor) => factor * power).find((value) => value >= rough);
    const top = step * Math.ceil(max / step);
    return { top, ticks: Array.from({ length: top / step + 1 }, (_, index) => index * step) };
  }

  const weekLabel = (week) => `${WN.formatDay(week.start)} – ${WN.formatDay(week.end)}`;

  function chart(weeks) {
    const $card = el('section.card.chart');
    const total = sum(weeks, 'notes') + sum(weeks, 'secrets');

    function draw() {
      const toggle = iconButton(chartAsTable ? 'Grafik olarak göster' : 'Tablo olarak göster', 'table', () => {
        chartAsTable = !chartAsTable;
        draw();
        $card.find('.card-head .icon-btn').trigger('focus');
      }, { 'aria-pressed': String(chartAsTable) });
      $card.empty().append(
        cardHead('chart', 'Eklenen kayıtlar',
          el('small', { text: `son ${WEEKS} hafta` }),
          el('span.spacer'),
          total > 0 && !chartAsTable && el('ul.legend', {}, SERIES.map(([key, label]) => el('li', {}, el(`span.swatch.series-${key}`), label))),
          total > 0 && toggle),
        total === 0 ? el('p.card-empty', { text: `Son ${WEEKS} haftada eklenen not veya şifre yok. Ekledikçe haftalık dağılımı burada görünür.` })
          : chartAsTable ? weekTable(weeks) : plot(weeks));
    }
    draw();
    return $card;
  }

  function plot(weeks) {
    const { top, ticks } = scale(Math.max(...weeks.map((week) => week.notes + week.secrets)));
    const $tip = el('div.tip', { role: 'status' }).prop('hidden', true);
    const columns = weeks.map((week, index) => el('div.column', { on: { pointerenter: () => activate(index) } },
      el('div.stack', {}, SERIES.filter(([key]) => week[key]).map(([key]) => el(`span.series-${key}`).css('flex-grow', String(week[key]))))
        .css('height', `${((week.notes + week.secrets) / top) * 100}%`)));
    let active = -1;

    function activate(index) {
      active = index;
      columns.forEach(($column, position) => $column.toggleClass('active', position === index));
      $tip.prop('hidden', index < 0);
      if (index < 0) return;
      const week = weeks[index];
      $tip.empty().append(el('small', { text: weekLabel(week) }),
        SERIES.map(([key, label]) => el('p', {}, el(`span.swatch.series-${key}`), el('strong', { text: number(week[key]) }), ` ${label.toLocaleLowerCase('tr')}`)))
        .css('left', `${((index + 0.5) / WEEKS) * 100}%`)
        .attr('data-side', index < 2 ? 'start' : index > WEEKS - 3 ? 'end' : 'middle');
    }

    return el('div.plot-wrap', {},
      el('div.plot', {
        tabindex: '0', role: 'group', 'aria-label': 'Haftalara göre eklenen not ve şifre kayıtları. Haftalar arasında sol ve sağ ok tuşlarıyla gezinin.',
        on: {
          pointerleave: () => activate(-1),
          blur: () => activate(-1),
          keydown: (event) => {
            const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            if (!step) return;
            event.preventDefault();
            activate(active < 0 ? WEEKS - 1 : Math.min(Math.max(active + step, 0), WEEKS - 1));
          },
        },
      },
      ticks.map((tick) => el('div.tick', {}, el('span', { text: number(tick) })).css('bottom', `${(tick / top) * 100}%`)),
      el('div.columns', {}, columns), $tip),
      el('div.weeks', { 'aria-hidden': 'true' }, weeks.map((week, index) =>
        el('span', { text: index === WEEKS - 1 ? 'Bu hafta' : WN.formatDay(week.start) }))));
  }

  function weekTable(weeks) {
    return el('div.table-responsive', {}, el('table.table', {},
      el('thead', {}, el('tr', {}, el('th', { text: 'Hafta' }), SERIES.map(([, label]) => el('th.num', { text: label })))),
      el('tbody', {}, weeks.toReversed().map((week) => el('tr', {},
        el('td', { text: weekLabel(week) }), SERIES.map(([key]) => el('td.num', { text: number(week[key]) })))))));
  }

  // ---- Projeler
  // Alan, açılacak sekme, birim, simge, renk
  const COUNTS = [
    ['tasks', 'tasks', 'açık iş', 'task', 'slate'], ['notes', 'notes', 'not', 'note', 'slate'], ['secrets', 'secrets', 'şifre', 'key', 'red'], ['files', 'files', 'dosya', 'file-text', 'gray'],
  ];

  /** Kartlar ya da sıralanabilir tablo; ikisi de aynı sırayı ve aynı satır sınırını kullanır. */
  function projectList({ ws, statuses }, projects) {
    const $card = el('section.card');
    const order = (project) => (project.folder === '' ? statuses.length : statuses.findIndex(([key]) => key === project.status));
    const columns = [
      ['name', 'Proje', (a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true, sensitivity: 'base' })],
      ['status', 'Durum', (a, b) => order(a) - order(b)],
      ['tasks', 'Açık iş', (a, b) => a.tasks - b.tasks],
      ['notes', 'Not', (a, b) => a.notes - b.notes],
      ['secrets', 'Şifre', (a, b) => a.secrets - b.secrets],
      ['files', 'Dosya', (a, b) => (a.files ?? -1) - (b.files ?? -1)],
      ['last', 'Son kayıt', (a, b) => (a.last ?? '').localeCompare(b.last ?? '')],
    ];
    const numeric = new Set(['tasks', 'notes', 'secrets', 'files']);

    function header([key, label]) {
      const sorted = sort.key === key;
      return el(`th${numeric.has(key) ? '.num' : ''}`, { scope: 'col', 'aria-sort': sorted ? (sort.desc ? 'descending' : 'ascending') : null },
        el('button.sort', {
          type: 'button', 'data-key': key,
          on: {
            click: () => {
              sort = { key, desc: sorted ? !sort.desc : key !== 'name' && key !== 'status' };
              draw();
              $card.find(`.sort[data-key="${key}"]`).trigger('focus');
            },
          },
        }, label, icon('sort')));
    }

    /** Sayıya basınca projenin ilgili sekmesi açılır. Simge yalnızca kartta vardır; tabloda sütunun adı yeter. */
    function count(project, [key, tab, label, iconName, hue], onCard = false) {
      const value = project[key];
      const text = value === null ? '—' : `${number(value)}${key === 'files' && ws.index.truncated.includes(project.folder) ? '+' : ''}`;
      return el(`button.count${value ? '' : '.zero'}${onCard ? `.hue-${hue}` : ''}`, {
        type: 'button', title: onCard && `${text} ${label}`, 'aria-label': `${project.name}: ${text} ${label}`, on: { click: () => go(project.id, tab) },
      }, onCard && icon(iconName), text);
    }

    const open = (project) => ({ click: (event) => { if (!event.target.closest('button')) go(project.id); } });
    const link = (project) => el('button.link', { type: 'button', text: project.name, on: { click: () => go(project.id) } });
    const last = ({ last: at }) => ({ text: at ? WN.formatRelative(at) : '—', title: at ? WN.formatDate(at) : null });

    function badge(project, missing) {
      if (missing) return el('span.badge.status.missing', {}, icon('alert'), 'Klasör yok');
      return project.folder !== '' && status(project.status, statuses.find(([key]) => key === project.status)[1]);
    }

    function row(project) {
      const missing = ws.missing.has(project.id);
      return el('tr', { on: open(project) },
        el('td.name', {}, el('div', {},
          tile(projectIcon(project, missing), projectHue(project, missing)),
          el('div', {},
            el('p', {}, link(project), !!project.pinned && icon('pin')),
            project.tags.length > 0 && el('small', { text: project.tags.join(', ') })))),
        el('td', {}, badge(project, missing)),
        COUNTS.map((column) => el('td.num', { 'data-key': column[0], 'data-label': column[2] }, count(project, column))),
        el(`td.when${project.last ? '' : '.none'}`, last(project)));
    }

    function projectCard(project) {
      const missing = ws.missing.has(project.id);
      const hue = projectHue(project, missing);
      const total = project.tasks + project.doneTasks;
      return el(`li.project-card.hue-${hue}`, { on: open(project) },
        el('div.project-cover', {}, cover(project), badge(project, missing)),
        tile(projectIcon(project, missing), hue),
        el('div.project-card-name', {},
          el('p', {}, link(project), !!project.pinned && icon('pin')),
          el('small', { text: project.tags.join(', ') || project.description || (project.folder === '' ? 'Projeye bağlı olmayan kayıtlar' : 'Etiket yok') })),
        el('div.project-progress', {}, meter(project.doneTasks, total),
          el('small', { text: total ? `${number(project.doneTasks)}/${number(total)} iş bitti` : 'Henüz iş yok' })),
        el('footer', {}, COUNTS.map((column) => count(project, column, true)), el('small.when', last(project))));
    }

    function draw() {
      const compare = columns.find(([key]) => key === sort.key)[2];
      const sorted = projects.toSorted((a, b) => (sort.desc ? compare(b, a) : compare(a, b)));
      const shown = showAll ? sorted : sorted.slice(0, ROWS);
      const asTable = tableChosen();
      $card.empty().append(
        cardHead('folder', 'Projeler', el('span.spacer'),
          iconButton(asTable ? 'Projeleri kart olarak göster' : 'Projeleri tablo olarak göster', asTable ? 'cards' : 'table', () => {
            localStorage.setItem(VIEW_KEY, asTable ? 'cards' : 'table');
            draw();
            $card.find('.card-head .icon-btn').trigger('focus');
          })),
        asTable ? el('div.table-responsive', {}, el('table.table.table-hover.projects', {},
          el('thead', {}, el('tr', {}, columns.map(header))),
          el('tbody', {}, shown.map(row))))
          : el('ul.project-cards', {}, shown.map(projectCard)),
        sorted.length > ROWS && el('footer.card-foot', {}, el('button.link', {
          type: 'button', text: showAll ? 'Daha az göster' : `Tümünü göster (${number(sorted.length)})`,
          on: { click: () => { showAll = !showAll; draw(); } },
        })));
    }
    draw();
    return $card;
  }

  // ---- Dikkat isteyenler
  function attention(ws, projects, oldSecrets, general, now) {
    const late = ws.repo.openTasks().filter((task) => WN.tasks.isLate(task, WN.dayKey(now)));
    const projectLinks = (rows) => rows.map((project) => [project.name, [project.id]]);
    const missing = projects.filter((project) => ws.missing.has(project.id));
    const quietSince = new Date(now - QUIET_DAYS * DAY).toISOString();
    const quiet = projects.filter((project) =>
      project.folder !== '' && ONGOING.includes(project.status) && !ws.missing.has(project.id) && project.last && project.last < quietSince);

    const items = [
      missing.length && {
        icon: 'alert', title: `${missing.length} projenin klasörü bulunamadı`,
        text: 'Adı değiştiyse projeyi düzenleyip yeni klasörü seçin.', links: projectLinks(missing),
      },
      !ws.repo.vaultParams() && {
        icon: 'lock', title: 'Şifre kasası kurulmadı',
        text: 'Şifre kaydetmek için önce ana parola belirleyin.', links: [['Ana parola belirle', [general.id, 'secrets']]],
      },
      late.length && {
        icon: 'task', hue: 'red', title: `${late.length} işin son tarihi geçti`,
        links: late.map((task) => [task.title, [task.project_id, 'tasks', { taskId: task.id }], task.project]),
      },
      oldSecrets.length && {
        icon: 'key', title: `${oldSecrets.length} şifre kaydı bir yıldır güncellenmedi`,
        links: oldSecrets.map((row) => [row.title, [row.project_id, 'secrets', { secretId: row.id }], row.project]),
      },
      quiet.length && {
        icon: 'clock', title: `Geliştirme ya da testteki ${quiet.length} projede ${QUIET_DAYS} gündür kayıt yok`,
        text: 'Durumu değiştiyse projeyi düzenleyip güncelleyin.', links: projectLinks(quiet),
      },
    ].filter(Boolean);

    return el('section.card', {},
      cardHead('alert', 'Dikkat isteyenler'),
      items.length ? el('ul.alerts', {}, items.map((item) => el('li', {},
        tile(item.icon, item.hue),
        el('div', {},
          el('strong', { text: item.title }),
          item.text && el('p.hint', { text: item.text }),
          el('div.alert-links', {},
            item.links.slice(0, LINKS).map(([label, target, project]) => el('button.link', { type: 'button', on: { click: () => go(...target) } },
              icon('chevron'), el('span', {}, label, project && el('small', { text: project })))),
            item.links.length > LINKS && el('small', { text: `ve ${item.links.length - LINKS} tane daha` }))))))
        : el('p.card-empty.calm', {}, icon('check'), 'Bekleyen bir şey yok.'));
  }

  // ---- Son notlar
  function recentNotes(notes) {
    return el('section.card', {},
      cardHead('note', 'Son notlar'),
      notes.length ? records(notes.map((note) => ({
        icon: 'note', title: note.title, detail: note.project, at: note.updated_at, click: () => go(note.project_id, 'notes', { noteId: note.id }),
      })))
        : el('p.card-empty', { text: 'Yazdığınız notlar burada, en son düzenlenen üstte görünür.' }));
  }

  // ---- Çalışma alanı
  function workspaceInfo(ws, isCurrent) {
    const $backup = el('dd', { text: '…' });
    ws.backups().then(([latest]) => {
      if (isCurrent()) $backup.text(latest ? WN.formatRelative(latest.date) : 'Henüz yok').attr('title', latest ? WN.formatDate(latest.date) : '');
    }).catch((error) => { console.warn('Yedekler okunamadı:', error); $backup.text('Okunamadı'); });
    const vault = !ws.repo.vaultParams() ? 'Kurulmadı' : ws.vault.unlocked ? 'Açık' : 'Kilitli';
    const scan = ws.scanning ? 'Sürüyor…' : ws.index.scannedAt ? WN.formatRelative(ws.index.scannedAt) : 'Yapılmadı';

    return el('section.card', {},
      cardHead('database', 'Çalışma alanı'),
      el('dl.info', {},
        el('dt', { text: 'Klasör' }), el('dd', { text: ws.repo.setting('rootPath') || ws.root.name }),
        el('dt', { text: 'Şifre kasası' }), el('dd', { text: vault }),
        el('dt', { text: 'Son yedek' }), $backup,
        el('dt', { text: 'Dosya taraması' }), el('dd', { text: scan })));
  }

  WN.views.home = { render };
})(window.WN, window.jQuery);
