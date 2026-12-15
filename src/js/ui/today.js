/* Bugün sayfası: arşivdekiler dışında bütün projelerin açık işleri ve bugün bitenler. Her iş, uyduğu ilk grupta bir kez görünür. */
(function (WN) {
  'use strict';

  const { el, button, empty } = WN.ui;

  const GROUPS = [
    ['late', 'Geciken'], ['today', 'Bugün'], ['doing', 'Devam eden'], ['waiting', 'Bekleyen'], ['later', 'Sonraki'], ['undated', 'Tarihi olmayan'], ['done', 'Bugün biten'],
  ];
  const LONG = new Set(['later', 'undated']); // bugünü ilgilendirmeyen gruplar kısa başlar
  const ROWS = 8;

  function groupOf(task, today) {
    if (task.status === 'done') return 'done';
    if (WN.tasks.isLate(task, today)) return 'late';
    if (task.due === today) return 'today';
    if (task.status !== 'todo') return task.status;
    return task.due ? 'later' : 'undated';
  }

  function render($host, { ws }) {
    const add = () => WN.shell.newTask();
    const { $card } = WN.tasks.board(ws, {
      showProject: true,
      groups: () => {
        const now = new Date();
        const tasks = [...ws.repo.openTasks(), ...ws.repo.tasksDoneSince(WN.startOfDay(now).toISOString())];
        const grouped = Map.groupBy(tasks, (task) => groupOf(task, WN.dayKey(now)));
        return GROUPS.map(([key, title]) => ({ key, title, tasks: grouped.get(key) ?? [], limit: LONG.has(key) ? ROWS : Infinity }));
      },
      none: () => empty('today', 'Açık iş yok', 'Projelere eklediğiniz işler burada toplanır: önce gecikenler ve bugünküler, sonra devam edenler ve bekleyenler.',
        button('İlk işi ekle', { variant: 'primary', click: add })),
      onChange: () => WN.shell.renderSidebar(),
    });
    $host.append(
      el('header.home-head', {},
        el('div', {}, el('h1', { text: 'Bugün' }), el('p.hint', { text: WN.formatLongDay(new Date()) })),
        el('span.spacer'),
        button('Yeni iş', { icon: 'plus', variant: 'primary', title: 'Son tarihi bugün olan iş ekle', click: add })),
      $card);
  }

  WN.views.today = { render };
})(window.WN);
