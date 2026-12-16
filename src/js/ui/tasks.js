/* İşler: gruplanmış iş listesi, iş penceresi ve projedeki İşler sekmesi. Bugün sayfası (today.js) aynı listeyi kullanır. */
(function (WN) {
  'use strict';

  const { el, icon, button, field, checkbox, select, tile, empty, modal, confirm, reportError } = WN.ui;

  // Anahtar, ad ve listelerdeki nokta (proje durumlarıyla aynı işaretler)
  const STATUSES = [['todo', 'Yapılacak', 'planned'], ['doing', 'Yapılıyor', 'active'], ['waiting', 'Bekliyor', 'waiting'], ['done', 'Bitti', 'done']];
  const TAB_GROUPS = [['doing', 'doing', 'slate'], ['waiting', 'waiting', 'red'], ['todo', 'task', 'slate'], ['done', 'check', 'gray']]; // durum, simge, renk
  const FIELD_HUES = { doing: 'slate', waiting: 'red' }; // satırdaki durum alanı; diğerleri gri
  const DONE_ROWS = 10;

  const statusOf = (key) => STATUSES.find(([status]) => status === key);
  const isLate = (task, today = WN.dayKey()) => task.status !== 'done' && !!task.due && task.due < today;

  /** Sayfa başlığındaki cümle: "2 iş gecikti, 1 iş bugün bitmeli." */
  function dueText(tasks, today) {
    const late = tasks.filter((task) => isLate(task, today)).length;
    const due = tasks.filter((task) => task.due === today).length;
    return `${[late && `${late} iş gecikti`, due && `${due} iş bugün bitmeli`].filter(Boolean).join(', ') || 'Bugün bitmesi gereken iş yok'}.`;
  }

  const blank = (projectId) => ({
    id: null, project_id: projectId, title: '', detail: '', status: 'todo', priority: 0, due: null, waiting_for: '', url: '',
  });

  /**
   * Gruplanmış iş listesi; değişikliği kendisi kaydeder ve kendini yeniler.
   * groups(): [{ key, title, icon, hue, tasks, limit }], boş gruplar çizilmez. none(): hiç iş yokken gösterilecek öğe.
   * showProject: satırda proje adı görünür. highlight: işaretlenip görünür yere kaydırılacak işin kimliği.
   */
  function board(ws, { groups, none, showProject = false, highlight, onChange }) {
    const $card = el('section.card.tasks', { 'aria-label': 'İşler' });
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

    function section({ key, title, icon: iconName, hue, tasks, limit = Infinity }) {
      if (highlight && tasks.findIndex((task) => task.id === highlight) >= limit) expanded.add(key);
      const shown = expanded.has(key) ? tasks : tasks.slice(0, limit);
      return el('section.task-group', { 'data-group': key },
        el('h2', {}, tile(iconName, hue), title, el(`small.hue-${hue}`, { text: tasks.length.toLocaleString('tr-TR') })),
        el('ul', {}, shown.map(row)),
        tasks.length > limit && el('button.link', {
          type: 'button', text: expanded.has(key) ? 'Daha az göster' : `Tümünü göster (${tasks.length.toLocaleString('tr-TR')})`,
          on: { click: () => { if (!expanded.delete(key)) expanded.add(key); draw(); } },
        }));
    }

    function row(task) {
      const done = task.status === 'done';
      const urgency = isLate(task) ? '.late.hue-red' : !done && task.due === WN.dayKey() ? '.today.hue-slate' : '';
      const url = WN.safeUrl(task.url);
      const day = done ? WN.formatRelative(task.done_at) : task.due && WN.formatDue(task.due);
      const detail = task.detail.slice(0, 140).replace(/\s+/g, ' ').trim();
      const meta = [
        showProject && el('button.link', {
          type: 'button', text: task.project, title: 'Projenin işlerini aç', on: { click: () => WN.shell.open(task.project_id, 'tasks', { taskId: task.id }) },
        }),
        task.status === 'waiting' && task.waiting_for && el('span', { text: `Beklenen: ${task.waiting_for}` }),
        url && el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: WN.shortUrl(url), title: url }),
        detail && el('span.task-detail', { text: detail }),
      ].filter(Boolean);

      return el(`li.task${done ? '.done' : ''}${task.id === highlight ? '.highlight' : ''}`, { 'data-id': task.id },
        el('input.form-check-input', {
          type: 'checkbox', prop: { checked: done }, 'data-control': 'check', 'aria-label': `${task.title}: bitti`,
          on: { change: () => setStatus(task, done ? 'todo' : 'done') },
        }),
        el('div.task-text', {},
          el('div.task-title', {},
            !!task.priority && el('span.task-flag', { title: 'Öncelikli' }, icon('flag'), el('span.visually-hidden', { text: 'Öncelikli' })),
            el('button.link', { type: 'button', text: task.title, title: 'Düzenle', 'data-control': 'title', on: { click: () => open(task) } })),
          meta.length > 0 && el('div.task-meta', {}, meta)),
        el(`small.task-day${urgency}`, {
          text: day || '', title: done ? `Bitti: ${WN.formatDate(task.done_at)}` : task.due ? `Son tarih: ${WN.formatLongDay(WN.fromDayKey(task.due))}` : null,
        }),
        select(STATUSES, task.status).addClass(`hue-${FIELD_HUES[task.status] ?? 'gray'}`).attr({ 'aria-label': `${task.title}: durum`, 'data-control': 'status', 'data-status': task.status })
          .on('change', (event) => setStatus(task, event.target.value)));
    }

    draw();
    return { $card, apply };
  }

  /** İş penceresi. task.id yoksa yeni iş açar. onDone, kayıt ya da silmeden sonra pencere kapanınca bir kez çağrılır. */
  function edit(ws, task, { focus, onDone }) {
    const projects = ws.repo.projects().filter((project) => !project.archived || project.id === task.project_id);
    const $title = el('input', { type: 'text', val: task.title, maxlength: 200 });
    const $project = select(projects.map((project) => [project.id, project.name]), task.project_id);
    const $status = select(STATUSES, task.status);
    const $waiting = el('input', { type: 'text', val: task.waiting_for, maxlength: 200, placeholder: 'Sistem ekibinden sunucu erişimi' });
    const $due = el('input', { type: 'date', val: task.due ?? '' });
    const $url = el('input', { type: 'text', inputmode: 'url', val: task.url, autocomplete: 'off', spellcheck: 'false' });
    const $detail = el('textarea', { rows: 4, val: task.detail });
    const priority = checkbox('Öncelikli', task.priority);
    const $waitingField = field('Kimden, ne bekleniyor?', $waiting);
    const showWaiting = () => $waitingField.prop('hidden', $status.val() !== 'waiting');
    $status.on('change', showWaiting);
    showWaiting();
    let result = null;

    const dialog = modal({
      title: task.id ? 'İşi düzenle' : 'Yeni iş',
      body: [
        field('İş', $title),
        el('div.field-row', {}, field('Proje', $project), field('Durum', $status)),
        $waitingField,
        el('div.field-row', {}, field('Son tarih', $due), field('Talep linki', $url)),
        priority.$node,
        field('Ayrıntı', $detail, 'Şifrelenmez. Parolaları Şifreler sekmesine kaydedin.'),
      ],
      extra: task.id && button('İşi sil', {
        variant: 'danger', icon: 'trash', click: async () => {
          const accepted = await confirm({
            title: 'İş silinsin mi?', text: `"${task.title}" işi silinir. Yalnızca yedekten geri getirilebilir.`, submit: 'İşi sil',
          });
          if (!accepted) return;
          ws.repo.deleteTask(task.id);
          result = { deleted: true };
          dialog.close();
          await ws.save();
        },
      }),
      submit: task.id ? 'Kaydet' : 'İşi ekle',
      onSubmit: async () => {
        const title = $title.val().trim();
        if (!title) throw new WN.UserError('İşin adını yazın.');
        if ($due[0].validity.badInput) throw new WN.UserError('Son tarih eksik ya da geçersiz.');
        const url = $url.val().trim() ? WN.typedUrl($url.val()) : '';
        if (url === null) throw new WN.UserError('Geçerli bir web adresi yazın. Örnek: https://talep.ornek.com/123');
        const saved = {
          id: task.id, project_id: $project.val(), title, detail: $detail.val().trim(), status: $status.val(),
          priority: priority.$input.prop('checked'), due: $due.val(), waiting_for: $waiting.val().trim(), url,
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
    const $title = el('input.form-control', { type: 'text', placeholder: 'Yeni iş yazın', 'aria-label': 'Yeni iş', maxlength: 200, autocomplete: 'off' });
    const { $card, apply } = board(ws, {
      highlight: options.taskId,
      groups: () => {
        const byStatus = Map.groupBy(ws.repo.tasks(project.id), (task) => task.status);
        return TAB_GROUPS.map(([key, iconName, hue]) => (
          { key, title: statusOf(key)[1], icon: iconName, hue, tasks: byStatus.get(key) ?? [], limit: key === 'done' ? DONE_ROWS : Infinity }));
      },
      none: () => empty('task', 'Bu projede henüz iş yok', 'Yapılacak işi yukarıya yazıp Enter\'a basın. Son tarih, öncelik ve talep linkini işin adına tıklayıp ekleyebilirsiniz.'),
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
      }, $title, button('Ekle', { icon: 'plus', variant: 'primary', type: 'submit' })),
      $card);
    if (options.taskId) $card.find('.highlight')[0]?.scrollIntoView({ block: 'center' });
  }

  WN.tasks = { board, edit, blank, isLate, dueText, statusOf };
  WN.views.tasks = { render };
})(window.WN);
