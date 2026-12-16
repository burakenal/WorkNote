/* İşler: gruplanmış iş listesi, iş penceresi ve projedeki İşler sekmesi. Bugün sayfası (today.js) aynı listeyi kullanır. */
(function (WN) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, iconButton, field, checkbox, select, empty, modal, confirm, copy, reportError } = WN.ui;

  // Anahtar, ad ve listelerdeki nokta (proje durumlarıyla aynı işaretler)
  const STATUSES = [['todo', t('Yapılacak'), 'planned'], ['doing', t('Yapılıyor'), 'active'], ['waiting', t('Bekliyor'), 'waiting'], ['done', t('Bitti'), 'done']];
  const TAB_GROUPS = ['doing', 'waiting', 'todo', 'done'];
  const DONE_ROWS = 10;
  const COMMIT_ROWS = 4;

  const statusOf = (key) => STATUSES.find(([status]) => status === key);
  const isLate = (task, today = WN.dayKey()) => task.status !== 'done' && !!task.due && task.due < today;

  /** Sayfa başlığındaki cümle: "2 iş gecikti, 1 iş bugün bitmeli." */
  function dueText(tasks, today) {
    const late = tasks.filter((task) => isLate(task, today)).length;
    const due = tasks.filter((task) => task.due === today).length;
    const parts = [late && t('{count} iş gecikti', { count: late }), due && t('{count} iş bugün bitmeli', { count: due })];
    return `${parts.filter(Boolean).join(', ') || t('Bugün bitmesi gereken iş yok')}.`;
  }

  const blank = (projectId) => ({
    id: null, project_id: projectId, title: '', detail: '', status: 'todo', priority: 0, due: null, waiting_for: '', ticket: '', url: '',
  });

  /** İşten üretilip kopyalanan adlar: [ad, simge, ad üretici]. */
  const NAMES = [
    [t('Dal adı'), t('Dal adını kopyala'), 'branch', (ws, task) => WN.naming.branch(ws.repo.setting('branchFormat'), task)],
    [t('Commit başlığı'), t('Commit başlığını kopyala'), 'commit', (ws, task) => WN.naming.commit(ws.repo.setting('commitFormat'), task)],
  ];
  const copyButton = (label, iconName, text) => iconButton(label, iconName, () => copy(text(), t('Kopyalandı: {text}', { text: text() })));

  /**
   * Gruplanmış iş listesi; değişikliği kendisi kaydeder ve kendini yeniler.
   * groups(): [{ key, title, tasks, limit }], boş gruplar çizilmez. none(): hiç iş yokken gösterilecek öğe.
   * showProject: satırda proje adı görünür. highlight: işaretlenip görünür yere kaydırılacak işin kimliği.
   */
  function board(ws, { groups, none, showProject = false, highlight, onChange }) {
    const $card = el('section.card.tasks', { 'aria-label': t('İşler') });
    const expanded = new Set();

    function draw() {
      const rows = () => [...$card[0].querySelectorAll('.task')];
      // Klavyeyle işaretlenen satır başka gruba geçince odak aynı sıradaki işte kalır.
      const active = $card[0].contains(document.activeElement) && document.activeElement.matches(':focus-visible') ? document.activeElement : null;
      const position = active ? rows().indexOf(active.closest('.task')) : -1;

      const filled = groups().filter((group) => group.tasks.length);
      $card.empty().append(filled.length ? filled.map(section) : none());

      if (position < 0) return;
      const row = rows()[Math.min(position, rows().length - 1)];
      row?.querySelector(`[data-control="${active.dataset.control}"]`)?.focus();
    }

    /** Sık yapılan, geri alınabilir değişiklik: son yedek yeniyse yeniden yedek alınmaz. */
    async function apply(change) {
      change();
      draw();
      onChange();
      await ws.save({ sparse: true });
    }

    const changed = () => { draw(); onChange(); };
    const open = (task, options) => edit(ws, task, { ...options, onDone: changed });

    function setStatus(task, status) {
      // Bekleyen işte asıl bilgi kimden ne beklendiğidir; pencere onu sorar, vazgeçilirse durum değişmez.
      if (status === 'waiting') {
        draw();
        open({ ...task, status }, { focus: 'waiting' });
      } else {
        apply(() => ws.repo.saveTask({ ...task, status })).catch(reportError);
      }
    }

    function section({ key, title, tasks, limit = Infinity }) {
      if (highlight && tasks.findIndex((task) => task.id === highlight) >= limit) expanded.add(key);
      const shown = expanded.has(key) ? tasks : tasks.slice(0, limit);
      return el('section.task-group', { 'data-group': key },
        el('h2', {}, title, el('small', { text: tasks.length.toLocaleString(WN.locale) })),
        el('ul', {}, shown.map(row)),
        tasks.length > limit && el('button.link', {
          type: 'button', text: expanded.has(key) ? t('Daha az göster') : t('Tümünü göster ({count})', { count: tasks.length }),
          on: { click: () => { if (!expanded.delete(key)) expanded.add(key); draw(); } },
        }));
    }

    function row(task) {
      const done = task.status === 'done';
      const urgency = isLate(task) ? '.late' : !done && task.due === WN.dayKey() ? '.today' : '';
      const url = WN.safeUrl(task.url);
      const day = done ? WN.formatRelative(task.done_at) : task.due && WN.formatDue(task.due);
      const detail = task.detail.slice(0, 140).replace(/\s+/g, ' ').trim();
      const meta = [
        showProject && el('button.link', {
          type: 'button', text: task.project, title: t('Projenin işlerini aç'), on: { click: () => WN.shell.open(task.project_id, 'tasks', { taskId: task.id }) },
        }),
        task.status === 'waiting' && task.waiting_for && el('span', { text: t('Beklenen: {what}', { what: task.waiting_for }) }),
        url ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: task.ticket ? WN.naming.label(task.ticket) : WN.shortUrl(url), title: url })
          : task.ticket && el('span', { text: WN.naming.label(task.ticket) }),
        detail && el('span.task-detail', { text: detail }),
      ].filter(Boolean);

      return el(`li.task${done ? '.done' : ''}${task.id === highlight ? '.highlight' : ''}`, { 'data-id': task.id },
        el('input.form-check-input', {
          type: 'checkbox', prop: { checked: done }, 'data-control': 'check', 'aria-label': t('{title}: bitti', { title: task.title }),
          on: { change: () => setStatus(task, done ? 'todo' : 'done') },
        }),
        el('div.task-text', {},
          el('div.task-title', {},
            !!task.priority && el('span.task-flag', { title: t('Öncelikli') }, icon('flag'), el('span.visually-hidden', { text: t('Öncelikli') })),
            el('button.link', { type: 'button', text: task.title, title: t('Düzenle'), 'data-control': 'title', on: { click: () => open(task) } }),
            !done && el('span.task-copy', {}, NAMES.map(([, label, iconName, make]) => copyButton(label, iconName, () => make(ws, task))))),
          meta.length > 0 && el('div.task-meta', {}, meta)),
        el(`small.task-day${urgency}`, {
          text: day || '', title: done ? t('Bitti: {date}', { date: WN.formatDate(task.done_at) }) : task.due ? t('Son tarih: {date}', { date: WN.formatLongDay(WN.fromDayKey(task.due)) }) : null,
        }),
        select(STATUSES, task.status).attr({ 'aria-label': t('{title}: durum', { title: task.title }), 'data-control': 'status', 'data-status': task.status })
          .on('change', (event) => setStatus(task, event.target.value)));
    }

    draw();
    return { $card, apply };
  }

  /**
   * İşin numarası geçen commit'ler, yenisi üstte. show(projectId, number) alanlar değiştikçe çağrılır; proje başına bir kez okunur.
   * Kaynak klasörü seçilmemişse ya da numara hiçbir commit'te geçmiyorsa görünmez.
   */
  function commitList(ws) {
    const $node = el('div.copy-line', { prop: { hidden: true } });
    const sources = new Map();
    let wanted = null;
    let expanded = false;

    async function read(projectId) {
      try {
        const source = await ws.repositories(projectId);
        return { ...source, commits: (await WN.git.allCommits(source?.found ?? [])).sort((a, b) => b.at - a.at) };
      } catch (error) {
        console.warn('Kaynak klasörü okunamadı', error);
        return { failed: true, commits: [] };
      }
    }

    async function show(projectId, number) {
      const asked = { projectId, number };
      wanted = asked;
      if (number && !sources.has(projectId)) sources.set(projectId, read(projectId));
      const { handle, allowed, failed, commits } = (number && await sources.get(projectId)) || { commits: [] };
      if (wanted !== asked) return; // okunurken alanlar değişti

      const allow = async () => {
        if (!(await WN.files.ensurePermission(handle, 'read'))) return;
        sources.delete(projectId);
        await show(wanted.projectId, wanted.number);
      };
      const rows = commits.filter(({ title }) => WN.naming.mentions(title, number));
      const shown = expanded ? rows : rows.slice(0, COMMIT_ROWS);
      const waiting = !!handle && !allowed;
      $node.prop('hidden', !rows.length && !failed && !waiting).empty().append(
        el('small', { text: t('Commit\'ler') }),
        failed ? el('span.hint', { text: t('Kaynak klasörü okunamadı.') })
          : waiting ? el('span.hint', { text: t('Tarayıcı yeniden izin istiyor.') })
            : el('ul.task-commits', {},
              shown.map(({ title, hash, repository, at }) => el('li', { title: `${title}\n${hash.slice(0, 7)} · ${WN.formatDate(at)}` },
                el('span', { text: title }), el('small', { text: [repository, WN.formatRelative(at)].filter(Boolean).join(' · ') }))),
              shown.length < rows.length && el('li', {}, el('button.link', {
                type: 'button', text: t('Tümünü göster ({count})', { count: rows.length }), on: { click: () => { expanded = true; show(projectId, number); } },
              }))),
        waiting && button(t('İzin ver'), { small: true, click: () => allow().catch(reportError) }));
    }

    return { $node, show };
  }

  /** İş penceresi. task.id yoksa yeni iş açar. onDone, kayıt ya da silmeden sonra pencere kapanınca bir kez çağrılır. */
  function edit(ws, task, { focus, onDone }) {
    const projects = ws.repo.projects().filter((project) => !project.archived || project.id === task.project_id);
    const $title = el('input', { type: 'text', val: task.title, maxlength: 200 });
    const $project = select(projects.map((project) => [project.id, project.name]), task.project_id);
    const $status = select(STATUSES, task.status);
    const $waiting = el('input', { type: 'text', val: task.waiting_for, maxlength: 200, placeholder: t('Sistem ekibinden sunucu erişimi') });
    const $due = el('input', { type: 'date', val: task.due ?? '' });
    const $ticket = el('input', { type: 'text', val: task.ticket, maxlength: 40, autocomplete: 'off', spellcheck: 'false' });
    const $url = el('input', { type: 'text', inputmode: 'url', val: task.url, autocomplete: 'off', spellcheck: 'false' });
    const $detail = el('textarea', { rows: 4, val: task.detail });
    const priority = checkbox(t('Öncelikli'), task.priority);
    const $waitingField = field(t('Kimden, ne bekleniyor?'), $waiting);
    const showWaiting = () => $waitingField.prop('hidden', $status.val() !== 'waiting');
    $status.on('change', showWaiting);
    showWaiting();
    // Yazılan işin adları; kaydetmeden de kopyalanır.
    const $names = el('div');
    const commits = commitList(ws);
    const $git = el('div.copy-lines', {}, $names, commits.$node);
    const typedTicket = () => $ticket.val().trim().replace(/^#\s*/, '');
    const typedUrl = () => ($url.val().trim() ? WN.typedUrl($url.val()) : '');
    function showNames() {
      const url = typedUrl() ?? '';
      const typed = { title: $title.val().trim(), ticket: typedTicket(), url };
      $ticket.attr('placeholder', WN.naming.numberIn(url));
      $git.prop('hidden', !typed.title);
      $names.empty().append(NAMES.map(([name, label, , make]) => {
        const text = make(ws, typed);
        return el('div.copy-line', {}, el('small', { text: name }), el('span', { text, title: text }), copyButton(label, 'copy', () => text));
      }));
      commits.show($project.val(), WN.naming.numberOf(typed));
    }
    for (const $input of [$title, $ticket, $url]) $input.on('input', showNames);
    $project.on('change', showNames);
    showNames();
    let result = null;

    const dialog = modal({
      title: task.id ? t('İşi düzenle') : t('Yeni iş'),
      body: [
        field(t('İş'), $title),
        el('div.field-row', {}, field(t('Proje'), $project), field(t('Durum'), $status)),
        $waitingField,
        el('div.field-row', {}, field(t('Son tarih'), $due), field(t('Talep no'), $ticket)),
        field(t('Talep linki'), $url),
        $git,
        priority.$node,
        field(t('Ayrıntı'), $detail, t('Şifrelenmez. Parolaları Bilgiler sekmesine kaydedin.')),
      ],
      extra: task.id && button(t('İşi sil'), {
        variant: 'danger', icon: 'trash', click: async () => {
          const accepted = await confirm({
            title: t('İş silinsin mi?'), text: t('"{title}" işi silinir. Yalnızca yedekten geri getirilebilir.', { title: task.title }), submit: t('İşi sil'),
          });
          if (!accepted) return;
          ws.repo.deleteTask(task.id);
          result = { deleted: true };
          dialog.close();
          await ws.save();
        },
      }),
      submit: task.id ? t('Kaydet') : t('İşi ekle'),
      onSubmit: async () => {
        const title = $title.val().trim();
        if (!title) throw new WN.UserError(t('İşin adını yazın.'));
        if ($due[0].validity.badInput) throw new WN.UserError(t('Son tarih eksik ya da geçersiz.'));
        const url = typedUrl();
        if (url === null) throw new WN.UserError(t('Geçerli bir web adresi yazın. Örnek: https://talep.ornek.com/123'));
        const saved = {
          id: task.id, project_id: $project.val(), title, detail: $detail.val().trim(), status: $status.val(),
          priority: priority.$input.prop('checked'), due: $due.val(), waiting_for: $waiting.val().trim(), ticket: typedTicket(), url,
        };
        ws.repo.saveTask(saved);
        result = saved;
        await ws.save({ sparse: true });
      },
      onClose: () => { if (result) onDone(result); },
    });
    if (focus === 'waiting') $waiting.trigger('focus');
  }

  // ---- Projedeki İşler sekmesi
  function render($host, { ws, project, options, recount }) {
    const $title = el('input.form-control', { type: 'text', placeholder: t('Yeni iş yazın'), 'aria-label': t('Yeni iş'), maxlength: 200, autocomplete: 'off' });
    const { $card, apply } = board(ws, {
      highlight: options.taskId,
      groups: () => {
        const byStatus = Map.groupBy(ws.repo.tasks(project.id), (task) => task.status);
        return TAB_GROUPS.map((key) => (
          { key, title: statusOf(key)[1], tasks: byStatus.get(key) ?? [], limit: key === 'done' ? DONE_ROWS : Infinity }));
      },
      none: () => empty('tasks', t('Bu projede henüz iş yok'), t('Yapılacak işi yukarıya yazıp Enter\'a basın. Son tarih, öncelik ve talep numarasını işin adına tıklayıp ekleyebilirsiniz.')),
      onChange: () => { recount(); WN.shell.renderSidebar(); },
    });

    $host.addClass('task-view').append(
      el('form.task-add', {
        novalidate: true,
        on: {
          submit: (event) => {
            event.preventDefault();
            const title = $title.val().trim();
            if (!title) return;
            $title.val('');
            apply(() => ws.repo.saveTask({ ...blank(project.id), title })).catch(reportError);
          },
        },
      }, $title, button(t('Ekle'), { icon: 'plus', variant: 'primary', type: 'submit' })),
      $card);
    if (options.taskId) $card.find('.highlight')[0]?.scrollIntoView({ block: 'center' });
  }

  WN.tasks = { board, edit, blank, isLate, dueText, statusOf };
  WN.views.tasks = { render };
})(window.WN);
