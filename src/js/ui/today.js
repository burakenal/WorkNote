/* Bugün sayfası: arşivdekiler dışında bütün projelerin açık işleri ve bugün bitenler. Her iş, uyduğu ilk grupta bir kez görünür. */
(function (WN) {
  'use strict';

  const { el, icon, button, reveal, empty } = WN.ui;
  const { hero, ring } = WN.visual;

  // Anahtar, ad, simge, renk
  const GROUPS = [
    ['late', 'Geciken', 'alert', 'red'], ['today', 'Bugün', 'today', 'slate'], ['doing', 'Devam eden', 'doing', 'slate'], ['waiting', 'Bekleyen', 'waiting', 'red'],
    ['later', 'Sonraki', 'later', 'gray'], ['undated', 'Tarihi olmayan', 'undated', 'gray'], ['done', 'Bugün biten', 'check', 'gray'],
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

  function render($host, { ws }) {
    const add = () => WN.shell.newTask();
    const $line = el('p.hero-line');
    const $ring = el('div.hero-aside');
    const $focus = el('ul.focus', { 'aria-label': 'İş sayıları' });

    /** Başlıktaki cümle, halka ve sayaçlar; listeyle aynı gruplardan beslenir. Sayaca basınca o gruba kayar. */
    function summarize(open, grouped, today) {
      const count = (key) => grouped.get(key)?.length ?? 0;
      const total = count('done') + count('late') + count('today');
      $line.text(WN.tasks.dueText(open, today));
      $ring.empty().append(total > 0 && ring(count('done'), total, 'Bugün biten'));
      $focus.empty().append(grouped.size > 0 && GROUPS.filter(([key]) => FOCUS.has(key)).map(([key, title, iconName, hue]) => el('li', {}, el(`button.stat.hue-${hue}`, {
        type: 'button', disabled: !count(key), on: { click: () => reveal($host.find(`[data-group="${key}"]`)[0]) },
      }, el('span', { text: title }), icon(iconName), el('strong.stat-value', { text: count(key).toLocaleString('tr-TR') })))));
    }

    const { $card } = WN.tasks.board(ws, {
      showProject: true,
      groups: () => {
        const now = new Date();
        const open = ws.repo.openTasks();
        const grouped = Map.groupBy([...open, ...ws.repo.tasksDoneSince(WN.startOfDay(now).toISOString())], (task) => groupOf(task, WN.dayKey(now)));
        summarize(open, grouped, WN.dayKey(now));
        return GROUPS.map(([key, title, iconName, hue]) => ({ key, title, icon: iconName, hue, tasks: grouped.get(key) ?? [], limit: LONG.has(key) ? ROWS : Infinity }));
      },
      none: () => empty('task', 'Açık iş yok', 'Projelere eklediğiniz işler burada toplanır: önce gecikenler ve bugünküler, sonra devam edenler ve bekleyenler.',
        button('İlk işi ekle', { variant: 'primary', click: add })),
      onChange: () => WN.shell.renderSidebar(),
    });
    $host.append(
      hero({
        hue: 'slate', art: 'calendar', title: 'Bugün', hint: el('p.hint', { text: WN.formatLongDay(new Date()) }), line: $line, aside: $ring,
        actions: button('Yeni iş', { icon: 'plus', variant: 'primary', title: 'Son tarihi bugün olan iş ekle', click: add }),
      }),
      $focus, $card);
  }

  WN.views.today = { render };
})(window.WN);
