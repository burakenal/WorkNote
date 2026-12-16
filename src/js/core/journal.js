/* Günlük: yayınlar, biten işler, elle eklenen kayıtlar, notlar ve commit'ler tek listede; "dün / bugün" ve haftalık rapor metinleri. */
(function (WN) {
  'use strict';

  const { t } = WN;

  const KINDS = ['release', 'task', 'entry', 'note', 'commit']; // bir günün içindeki sıra
  const LOOK_BACK = 7; // "dün": son bir haftada kayıt olan en yakın gün (pazartesi günü cuma)

  function addDays(day, count) {
    const date = WN.fromDayKey(day);
    date.setDate(date.getDate() + count);
    return WN.dayKey(date);
  }

  /** Günlük satırı ve rapor maddesi: "2.4.1 yayınlandı (Canlı): Giriş hatası düzeltildi" */
  const releaseText = ({ version, environment, detail }) => `${t('{version} yayınlandı ({environment})', { version, environment })}${detail && `: ${detail}`}`;

  /**
   * from ile until (hariç) arasındaki günlerin maddeleri; gün, proje, tür ve saat sırasında.
   * Arşivdeki projeler de katılır: geçmişte yapılan iş, proje arşivlenince kaybolmaz.
   */
  function items(repo, commits, from, until) {
    const order = new Map(repo.projects().map((project, index) => [project.id, { index, name: project.name }]));
    const inRange = (day) => day >= from && day < until;
    const at = (iso) => ({ day: WN.dayKey(new Date(iso)), at: Date.parse(iso) });
    const stored = repo.journal(from, until);
    return [
      ...stored.releases.map((row) => ({ kind: 'release', id: row.id, project_id: row.project_id, title: releaseText(row), day: row.day, at: Date.parse(row.created_at), release: row })),
      ...stored.tasks.map((row) => ({ kind: 'task', id: row.id, project_id: row.project_id, title: row.title, ...at(row.done_at) })),
      ...stored.entries.map((row) => ({ kind: 'entry', id: row.id, project_id: row.project_id, title: row.text, day: row.day, at: Date.parse(row.created_at) })),
      ...stored.notes.flatMap((row) => {
        const note = { kind: 'note', id: row.id, project_id: row.project_id, title: row.title };
        const created = { ...note, ...at(row.created_at), detail: t('eklendi') };
        const updated = { ...note, ...at(row.updated_at), detail: t('güncellendi') };
        return created.day === updated.day ? [created] : [created, updated];
      }),
      ...commits.map((row) => ({ kind: 'commit', id: row.hash, project_id: row.project_id, title: row.title, detail: row.repository, day: WN.dayKey(new Date(row.at)), at: row.at })),
    ].filter((item) => inRange(item.day) && order.has(item.project_id))
      .map((item) => ({ ...item, project: order.get(item.project_id).name }))
      .sort((a, b) => a.day.localeCompare(b.day) || order.get(a.project_id).index - order.get(b.project_id).index ||
        KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.at - b.at);
  }

  const bullet = (text) => `- ${text.trim().replace(/\s*\n\s*/g, '\n  ')}`;

  /** "Proje:" satırı ve altında maddeler: projeler menüdeki sırada; yayınlar ve biten işler önce, planlananlar (kind yok) sonda. Aynı madde bir projede bir kez yazılır. */
  function byProject(repo, rows, separator) {
    const groups = Map.groupBy(rows, (row) => row.project_id);
    const rank = ({ kind }) => (kind ? KINDS.indexOf(kind) : KINDS.length);
    return repo.projects().filter((project) => groups.has(project.id)).map((project) => {
      const list = groups.get(project.id).toSorted((a, b) => rank(a) - rank(b));
      return [`${project.name}:`, ...new Set(list.map((row) => bullet(row.title)))].join('\n');
    }).join(separator);
  }

  const waitingFor = (tasks) => tasks.filter((task) => task.status === 'waiting')
    .map((task) => bullet(`${task.project}: ${task.title}${task.waiting_for ? ` (${task.waiting_for})` : ''}`));

  const section = (title, body) => body && `${title}\n${body}`;
  const chosen = (rows, { commits, notes }) => rows.filter((row) => (row.kind !== 'commit' || commits) && (row.kind !== 'note' || notes));

  /** Kısa durum: önceki iş günü, bugün yapılan ve sıradaki işler, beklenenler. */
  function standup(repo, commits, options, now = new Date()) {
    const today = WN.dayKey(now);
    const rows = chosen(items(repo, commits, addDays(today, -LOOK_BACK), addDays(today, 1)), options);
    const last = rows.findLast((row) => row.day < today)?.day;
    const yesterday = addDays(today, -1);
    const open = repo.openTasks();
    const plan = open.filter((task) => task.status === 'doing' || (task.status === 'todo' && task.due && task.due <= today))
      .map((task) => ({ project_id: task.project_id, title: `${task.title} (${task.status === 'doing' ? t('devam ediyor') : t('yapılacak')})` }));
    const named = (day) => WN.formatDayName(WN.fromDayKey(day));
    const none = bullet(t('Kayıt yok'));
    return [
      section(last && last !== yesterday ? named(last) : t('Dün ({day})', { day: named(yesterday) }), last ? byProject(repo, rows.filter((row) => row.day === last), '\n') : none),
      section(t('Bugün ({day})', { day: named(today) }), byProject(repo, [...rows.filter((row) => row.day === today), ...plan], '\n') || none),
      section(t('Beklenen'), waitingFor(open).join('\n')),
    ].filter(Boolean).join('\n\n');
  }

  /** monday ile başlayan haftanın raporu. Süren ve beklenen işler yalnızca içinde bulunulan haftada yazılır; geçmişteki halleri saklanmaz. */
  function weekly(repo, commits, monday, options, now = new Date()) {
    const until = addDays(monday, 7);
    const rows = chosen(items(repo, commits, monday, until), options);
    const open = until > WN.dayKey(now) ? repo.openTasks() : [];
    return [
      t('Haftalık rapor: {range}', { range: WN.formatDayRange(WN.fromDayKey(monday), WN.fromDayKey(addDays(monday, 6))) }),
      byProject(repo, rows, '\n\n') || t('Bu hafta kayıt yok.'),
      section(t('Devam eden'), open.filter((task) => task.status === 'doing').map((task) => bullet(`${task.project}: ${task.title}`)).join('\n')),
      section(t('Beklenen'), waitingFor(open).join('\n')),
    ].filter(Boolean).join('\n\n');
  }

  WN.journal = { addDays, items, standup, weekly };
})(window.WN);
