/* Bugün sayfası: günün yemeği, arşivdekiler dışında bütün projelerin açık işleri ve bugün bitenler. Her iş, uyduğu ilk grupta bir kez görünür. */
(function (WN, $) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, reveal, empty, reportError } = WN.ui;

  const GROUPS = [
    ['late', t('Geciken')], ['today', t('Bugün')], ['doing', t('Devam eden')], ['waiting', t('Bekleyen')], ['later', t('Sonraki')], ['undated', t('Tarihi olmayan')], ['done', t('Bugün biten')],
  ];
  const FOCUS = new Set(['late', 'today', 'doing', 'waiting']); // üstteki sayaçlar
  const LONG = new Set(['later', 'undated']); // bugünü ilgilendirmeyen gruplar kısa başlar
  const ROWS = 8;

  function groupOf(task, today) {
    if (task.status === 'done') return 'done';
    if (WN.tasks.isLate(task, today)) return 'late';
    if (task.due === today) return 'today';
    if (task.status !== 'todo') return task.status;
    return task.due ? 'later' : 'undated';
  }

  function render($host, { ws, isCurrent }) {
    const add = () => WN.shell.newTask();
    const $line = el('p.page-line');
    const $focus = el('ul.card.focus', { 'aria-label': t('İş sayıları') });

    /** Başlıktaki cümle ve sayaçlar; listeyle aynı gruplardan beslenir. Sayaca basınca o gruba kayar; sonuncusu günün ilerlemesidir. */
    function summarize(open, grouped, today) {
      const count = (key) => grouped.get(key)?.length ?? 0;
      const total = count('done') + count('late') + count('today');
      $line.text(WN.tasks.dueText(open, today));
      const stat = (title, value) => [el('span', { text: title }), el('strong.stat-value', { text: value })];
      $focus.empty().prop('hidden', !grouped.size).append(
        GROUPS.filter(([key]) => FOCUS.has(key)).map(([key, title]) => el('li', {}, el(`button.stat.${key}`, {
          type: 'button', disabled: !count(key), on: { click: () => reveal($host.find(`[data-group="${key}"]`)[0]) },
        }, stat(title, count(key).toLocaleString(WN.locale))))),
        el('li', {}, el('div.stat.done', { title: t('Geciken ve bugünkü işlerle birlikte') }, stat(t('Bugün biten'), `${count('done')}/${total}`))));
    }

    const $push = el('div.push-notice');
    let shownPush = null;

    /** Push edilmemiş commit'i olan projeler. Saklanmaz; sayfa açılırken ve pencereye dönülünce okunur. */
    async function readPush() {
      const { rows, waiting, failed } = await ws.readUnpushed();
      const signature = JSON.stringify([rows, waiting, failed]);
      if (!isCurrent() || signature === shownPush) return;
      shownPush = signature;
      const names = (list) => list.map(({ project }) => project.name).join(', ');
      const projects = [...Map.groupBy(rows, ({ project }) => project.id).values()];
      $push.empty().append(
        projects.length > 0 && el('p.notice.quiet', {}, icon('commit'), el('span', {}, `${t('Push edilmemiş commit\'ler:')} `, projects.map((repositories, index) => [
          index > 0 && ', ',
          el('button.link', {
            type: 'button', text: `${repositories[0].project.name} (${repositories.reduce((total, { count }) => total + count, 0)})`,
            title: repositories.map(({ repository, count, branches }) => `${[repository, branches.join(', ')].filter(Boolean).join(' · ')} (${count})`).join('\n'),
            on: { click: () => WN.shell.open(repositories[0].project.id, 'overview') },
          }),
        ]))),
        waiting.length > 0 && el('p.notice.quiet', {}, icon('info'),
          el('span', { text: t('Push durumu okunamadı, tarayıcı kaynak klasörleri için yeniden izin istiyor: {names}', { names: names(waiting) }) }),
          button(t('İzin ver'), { small: true, click: () => WN.source.allow(waiting).then(readPush).catch(reportError) })),
        failed.length > 0 && el('p.notice.quiet', {}, icon('info'), el('span', { text: t('Push durumu okunamadı: {names}', { names: names(failed) }) })));
    }

    const meals = WN.meals.card(ws);
    const { $card } = WN.tasks.board(ws, {
      showProject: true,
      groups: () => {
        const now = new Date();
        const open = ws.repo.openTasks();
        const grouped = Map.groupBy([...open, ...ws.repo.tasksDoneSince(WN.startOfDay(now).toISOString())], (task) => groupOf(task, WN.dayKey(now)));
        summarize(open, grouped, WN.dayKey(now));
        return GROUPS.map(([key, title]) => ({ key, title, tasks: grouped.get(key) ?? [], limit: LONG.has(key) ? ROWS : Infinity }));
      },
      none: () => empty('tasks', t('Açık iş yok'), t('Projelere eklediğiniz işler burada toplanır: önce gecikenler ve bugünküler, sonra devam edenler ve bekleyenler.'),
        button(t('İlk işi ekle'), { variant: 'primary', click: add })),
      onChange: () => WN.shell.renderSidebar(),
    });
    $host.append(
      WN.visual.pageHead({
        title: t('Bugün'), hint: el('p.hint', { text: WN.formatLongDay(new Date()) }), line: $line,
        actions: button(t('Yeni iş'), { icon: 'plus', variant: 'primary', title: t('Son tarihi bugün olan iş ekle'), click: add }),
      }),
      $focus, meals.$card, $push, $card);

    readPush().catch(reportError);
    $(document).off('wn:focus.today').on('wn:focus.today', () => {
      if (!isCurrent()) { $(document).off('wn:focus.today'); return; }
      meals.draw();
      readPush().catch(reportError);
    });
  }

  WN.views.today = { render };
})(window.WN, window.jQuery);
