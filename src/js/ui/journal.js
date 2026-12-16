/* Günlük sayfası: haftanın günleri; yayınlar, biten işler, elle eklenen kayıtlar, notlar ve commit'ler. Kopyalanacak raporlar da buradan açılır. */
(function (WN, $) {
  'use strict';

  const { el, icon, button, iconButton, field, checkbox, select, cardHead, reveal, modal, confirm, copy, reportError } = WN.ui;

  // Ad, simge, sayının birimi, renk
  const KINDS = {
    release: ['Yayın', 'release', 'yayın', 'red'], task: ['Biten iş', 'check', 'iş', 'slate'], entry: ['Kayıt', 'entry', 'kayıt', 'gray'],
    note: ['Not', 'note', 'not', 'slate'], commit: ['Commit', 'commit', 'commit', 'gray'],
  };
  const COMMIT_ROWS = 5;

  let shownWeek = null; // pazartesinin gün anahtarı; null: içinde bulunulan hafta
  let include = { commits: true, notes: false }; // raporlara girecekler
  let refreshPage = () => {};

  const thisWeek = () => WN.dayKey(WN.weekStart(new Date()));

  /** Türlere göre sayılar, KINDS sırasıyla; olmayan tür yer almaz. */
  const countsOf = (items) => Object.entries(KINDS)
    .map(([kind, [, , unit]]) => ({ count: items.filter((item) => item.kind === kind).length, unit })).filter(({ count }) => count);
  const countText = (items) => countsOf(items).map(({ count, unit }) => `${count} ${unit}`).join(', ') || 'Kayıt yok';

  const projectOptions = (ws, keep) => ws.repo.projects().filter((project) => !project.archived || project.id === keep).map((project) => [project.id, project.name]);

  function checkDay($day) {
    if ($day[0].validity.badInput || !$day.val()) throw new WN.UserError('Günü seçin.');
    if ($day.val() > WN.dayKey()) throw new WN.UserError('Günlüğe ileri tarihli kayıt eklenemez. Yapılacaklar için iş ekleyin.');
    return $day.val();
  }

  /** options verilirse sayfa yeniden açılıyordur: istenen günün ya da içinde bulunulan haftanın başına dönülür. */
  function render($host, { ws, options, isCurrent }) {
    if (options) {
      const week = options.day ? WN.dayKey(WN.weekStart(WN.fromDayKey(options.day))) : null;
      shownWeek = week === thisWeek() ? null : week;
    }
    const expanded = new Set();
    let shownHistory = null;
    let target = options?.entryId; // aramadan gelinen kayıt; commit'ler gelip liste uzayınca da görünür kalsın, sonra kaydırma kullanıcınındır

    const $range = el('p.hint');
    const $next = iconButton('Sonraki hafta', 'chevron', () => move(7));
    const $today = button('Bu hafta', { click: () => { shownWeek = null; draw(); } });
    const $notice = el('div.journal-notice');
    const $week = el('section.card.week.hue-slate', { 'aria-label': 'Haftanın kayıtları' });
    const $days = el('div.journal');

    const $text = el('input.form-control', { type: 'text', placeholder: 'Ne yaptınız? Toplantı, inceleme, destek…', 'aria-label': 'Günlük kaydı', maxlength: 500, autocomplete: 'off' });
    const $project = select(projectOptions(ws), ws.repo.projects()[0].id).attr('aria-label', 'Proje');
    const $day = el('input.form-control', { type: 'date', val: WN.dayKey(), max: WN.dayKey(), 'aria-label': 'Gün' });

    function move(days) {
      const week = WN.journal.addDays(shownWeek ?? thisWeek(), days);
      shownWeek = week >= thisWeek() ? null : week;
      draw();
    }

    async function add(event) {
      event.preventDefault();
      const text = $text.val().trim();
      if (!text) { $text.trigger('focus'); return; }
      const day = checkDay($day);
      ws.repo.saveEntry({ project_id: $project.val(), day, text });
      $text.val('').trigger('focus');
      const week = WN.dayKey(WN.weekStart(WN.fromDayKey(day)));
      shownWeek = week === thisWeek() ? null : week;
      draw();
      await ws.save({ sparse: true });
    }

    function draw() {
      const today = WN.dayKey();
      const monday = shownWeek ?? thisWeek();
      const week = Array.from({ length: 7 }, (_, index) => WN.journal.addDays(monday, index));
      const byDay = Map.groupBy(WN.journal.items(ws.repo, ws.history.commits, monday, WN.journal.addDays(monday, 7)), (item) => item.day);
      shownHistory = JSON.stringify(ws.history);
      $range.text(WN.formatDayRange(WN.fromDayKey(week[0]), WN.fromDayKey(week[6])));
      $next.add($today).prop('disabled', shownWeek === null);
      $day.attr('max', today);
      drawNotice();
      // Boş iş günleri de görünür ki eksik kalan gün fark edilsin; boş hafta sonu yer kaplamaz.
      const shown = week.filter((day, index) => byDay.has(day) || day === today || (day < today && index < 5)).reverse();
      drawWeek(week, new Set(shown), byDay, today);
      $days.empty().append(shown.map((day) => dayCard(day, today, byDay.get(day) ?? [])));
      if (target) $days.find('.highlight')[0]?.scrollIntoView({ block: 'center' });
    }

    /** Haftanın yedi günü: sütunun boyu o günün kayıt sayısı, türleri ipucunda; güne basınca o günün kartına kayar. */
    function drawWeek(week, shown, byDay, today) {
      const most = Math.max(1, ...week.map((day) => byDay.get(day)?.length ?? 0));
      $week.empty().append(
        cardHead('chart', 'Haftanın kayıtları'),
        el('ol.week-days', {}, week.map((day) => {
          const items = byDay.get(day) ?? [];
          const date = WN.fromDayKey(day);
          return el('li', {}, el(`button.week-day${day === today ? '.today' : ''}`, {
            type: 'button', disabled: !shown.has(day), title: countText(items), 'aria-label': `${WN.formatDayName(date)}: ${countText(items)}`,
            on: { click: () => reveal($days.find(`[data-day="${day}"]`)[0]) },
          },
          el('span.week-bar', {}, items.length > 0 && el('span').css('height', `${(items.length / most) * 100}%`)),
          el('small', { text: WN.formatWeekday(date) }), el('strong', { text: String(date.getDate()) })));
        })));
    }

    function drawNotice() {
      const { loaded, sources, waiting, failed } = ws.history;
      const names = (rows) => rows.map(({ project }) => project.name).join(', ');
      $notice.empty().append(
        waiting.length > 0 && el('p.notice', {}, icon('alert'),
          el('span', { text: `Tarayıcı kaynak klasörleri için yeniden izin istiyor; commit'leri eksik: ${names(waiting)}` }),
          button('İzin ver', { small: true, click: () => allow(waiting).catch(reportError) })),
        failed.length > 0 && el('p.notice', {}, icon('alert'),
          el('span', { text: `Kaynak klasörü okunamadı: ${names(failed)}. Projenin Özet sekmesinden yeniden seçin.` })),
        loaded && sources === 0 && el('p.notice.quiet', {}, icon('info'),
          el('span', { text: 'Commit\'ler yalnızca kaynak klasörü seçilen projelerden okunur. Seçmek için projenin Özet sekmesindeki Kaynak kod kartını kullanın.' })));
    }

    async function allow(waiting) {
      try {
        for (const { handle } of waiting) if (!(await WN.files.ensurePermission(handle, 'read'))) break;
      } catch (error) {
        // Tarayıcı bir tıklamada tek izin penceresi açabilir; kalanlar uyarıda durur, düğmeye yeniden basılır.
        if (error.name !== 'SecurityError') throw error;
      }
      await read();
    }

    /** Commit'ler saklanmadığı için sayfa açılırken ve pencereye dönülünce okunur; değişmediyse liste olduğu gibi kalır. */
    async function read() {
      await ws.readHistory();
      if (isCurrent() && JSON.stringify(ws.history) !== shownHistory) draw();
      target = null;
    }

    function dayCard(day, today, items) {
      const name = WN.formatDayName(WN.fromDayKey(day));
      return el(`section.card.journal-day${items.length ? '' : '.empty-day'}`, { 'data-day': day },
        el('header.card-head', {},
          el('h2', { text: name }),
          day === today ? el('small', { text: 'Bugün' }) : day === WN.journal.addDays(today, -1) && el('small', { text: 'Dün' }),
          el('span.spacer'),
          el('small', { text: countText(items) }),
          iconButton(`${name}: kayıt ekle`, 'plus', () => { $day.val(day); $text.trigger('focus'); }, { title: 'Bu güne kayıt ekle' })),
        [...Map.groupBy(items, (item) => item.project_id).values()].map((rows) => projectGroup(day, rows)));
    }

    /** Aynı depoda aynı başlıkla yapılan commit'ler tek satırda toplanır: "3 kez". */
    function mergeCommits(rows) {
      return [...Map.groupBy(rows.filter((row) => row.kind === 'commit'), (row) => `${row.detail}\n${row.title}`).values()]
        .map((same) => ({ ...same.at(-1), count: same.length })).sort((a, b) => a.at - b.at);
    }

    function projectGroup(day, rows) {
      const [{ project, project_id: projectId }] = rows;
      const key = `${day} ${projectId}`;
      const commits = mergeCommits(rows);
      const older = commits.slice(0, -COMMIT_ROWS).reduce((total, commit) => total + commit.count, 0);
      const shown = [...rows.filter((row) => row.kind !== 'commit'), ...(expanded.has(key) ? commits : commits.slice(-COMMIT_ROWS))];
      const $group = el('div.journal-project', {},
        el('h3', {}, el('button.link', { type: 'button', text: project, title: 'Projeyi aç', on: { click: () => WN.shell.open(projectId) } })),
        el('ul', {}, shown.map(row), older > 0 && el('li.more', {}, el('button.link', {
          type: 'button', text: expanded.has(key) ? 'Daha az göster' : `${older} commit daha`,
          on: {
            click: () => {
              if (!expanded.delete(key)) expanded.add(key);
              const $next = projectGroup(day, rows);
              $group.replaceWith($next);
              $next.find('.more button').trigger('focus');
            },
          },
        }))));
      return $group;
    }

    function row(item) {
      const [label, iconName, , hue] = KINDS[item.kind];
      const open = {
        task: () => WN.shell.open(item.project_id, 'tasks', { taskId: item.id }),
        note: () => WN.shell.open(item.project_id, 'notes', { noteId: item.id }),
        entry: () => edit(item),
        release: () => WN.environments.editRelease(ws, item.release, { onDone: () => redraw(item) }),
      }[item.kind];
      return el(`li.journal-item${options?.entryId === item.id ? '.highlight' : ''}`, { 'data-id': item.id, 'data-kind': item.kind },
        el(`span.journal-kind.hue-${hue}`, { title: label }, icon(iconName), el('span.visually-hidden', { text: label })),
        open ? el('button.link', { type: 'button', text: item.title, title: ['entry', 'release'].includes(item.kind) ? 'Düzenle' : 'Aç', on: { click: open } }) : el('span', { text: item.title }),
        el('small', { text: [item.detail, item.count > 1 && `${item.count} kez`].filter(Boolean).join(' · ') }),
        el('small.journal-time', { text: ['entry', 'release'].includes(item.kind) ? '' : WN.formatTime(item.at) }));
    }

    /** Günlükten düzenlenen ya da silinen kayıttan sonra. */
    function redraw(item) {
      if (!isCurrent()) return;
      draw();
      $days.find(`[data-id="${item.id}"] button`).trigger('focus');
    }

    function edit(item) {
      const $entry = el('textarea', { rows: 3, val: item.title, maxlength: 2000 });
      const $entryProject = select(projectOptions(ws, item.project_id), item.project_id);
      const $entryDay = el('input', { type: 'date', val: item.day, max: WN.dayKey() });
      let changed = false;
      const dialog = modal({
        title: 'Günlük kaydını düzenle',
        body: [field('Kayıt', $entry), el('div.field-row', {}, field('Proje', $entryProject), field('Gün', $entryDay))],
        extra: button('Kaydı sil', {
          variant: 'danger', icon: 'trash', click: async () => {
            const accepted = await confirm({ title: 'Kayıt silinsin mi?', text: 'Günlük kaydı silinir. Yalnızca yedekten geri getirilebilir.', submit: 'Kaydı sil' });
            if (!accepted) return;
            ws.repo.deleteEntry(item.id);
            changed = true;
            dialog.close();
            await ws.save();
          },
        }),
        submit: 'Kaydet',
        onSubmit: async () => {
          const text = $entry.val().trim();
          if (!text) throw new WN.UserError('Kayıt boş olamaz.');
          ws.repo.saveEntry({ id: item.id, project_id: $entryProject.val(), day: checkDay($entryDay), text });
          changed = true;
          await ws.save({ sparse: true });
        },
        onClose: () => { if (changed) redraw(item); },
      });
    }

    /** Metin kopyalanmadan önce görülür ve düzeltilebilir. */
    async function report(title, build) {
      await reading;
      const commits = checkbox('Commit\'ler', include.commits);
      const notes = checkbox('Not başlıkları', include.notes);
      const $report = el('textarea.report', { rows: 16, spellcheck: 'false' });
      const fill = () => {
        include = { commits: commits.$input.prop('checked'), notes: notes.$input.prop('checked') };
        $report.val(build(include));
      };
      let text = null;
      fill();
      const { $dialog } = modal({
        title,
        wide: true,
        body: [
          el('div.report-options', { on: { change: fill } }, commits.$node, notes.$node),
          field('Metin', $report, 'Kopyalamadan önce düzeltebilirsiniz. Yukarıdaki seçim değişince metin yeniden yazılır.'),
        ],
        submit: 'Kopyala',
        cancel: 'Kapat',
        onSubmit: () => { text = $report.val(); },
        onClose: () => { if (text !== null) copy(text, 'Rapor panoya kopyalandı.'); },
      });
      $dialog.find('[type=submit]').trigger('focus');
    }

    $host.append(
      WN.visual.hero({
        hue: 'slate', art: 'journal', title: 'Günlük', hint: $range,
        extra: el('div.week-nav', {}, iconButton('Önceki hafta', 'previous', () => move(-7)), $next, $today),
        actions: [
          button('Dün / bugün', { icon: 'copy', title: 'Kısa durum metnini hazırla', click: () => report('Dün / bugün', (chosen) => WN.journal.standup(ws.repo, ws.history.commits, chosen)) }),
          button('Haftalık rapor', {
            icon: 'copy', title: 'Gösterilen haftanın raporunu hazırla',
            click: () => report('Haftalık rapor', (chosen) => WN.journal.weekly(ws.repo, ws.history.commits, shownWeek ?? thisWeek(), chosen)),
          }),
        ],
      }),
      $week,
      el('form.task-add.journal-add', { novalidate: true, on: { submit: (event) => add(event).catch(reportError) } },
        $text, $project, $day, button('Ekle', { icon: 'plus', variant: 'primary', type: 'submit' })),
      $notice, $days);

    draw();
    let reading = read().catch(reportError);
    refreshPage = () => { if (isCurrent()) draw(); };
    $(document).off('wn:focus.journal').on('wn:focus.journal', () => {
      if (isCurrent()) reading = read().catch(reportError);
      else $(document).off('wn:focus.journal');
    });
  }

  /** refresh: sayfayı baştan kurmadan listeyi yeniler; yazılmakta olan kayıt kaybolmaz. */
  WN.views.journal = { render, refresh: () => refreshPage() };
})(window.WN, window.jQuery);
