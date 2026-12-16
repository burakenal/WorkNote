/* Uygulamanın tüm SQL'i burada. Arayüz katmanı doğrudan sorgu yazmaz. */
(function (WN) {
  'use strict';

  const { t, locale } = WN;

  const now = () => new Date().toISOString();
  const newId = () => crypto.randomUUID();

  const DEFAULTS = {
    name: t('Çalışma alanım'),
    logo: '', // küçültülmüş PNG, data: adresi olarak
    rootPath: '',
    autoLockMinutes: '0', // 0: kullanıcı kilitleyene kadar açık kalır
    branchFormat: WN.naming.formats.branch,
    commitFormat: WN.naming.formats.commit,
    meals: '{}', // portaldan yapıştırılan yemek listesi, güne göre (core/meals.js)
    ignored: 'node_modules, bin, obj, packages, dist, System Volume Information',
  };

  /** Her arama sözcüğü ifadede geçmeli (AND). */
  function matchAll(expression, words) {
    return {
      where: words.map(() => `fold(${expression}) LIKE ? ESCAPE '\\'`).join(' AND '),
      params: words.map((word) => `%${word.replace(/[\\%_]/g, '\\$&')}%`),
    };
  }

  const byTitle = (a, b) => a.title.localeCompare(b.title, locale, { numeric: true, sensitivity: 'base' });

  /** Projenin ekranda görünen adı; p: projects. */
  const PROJECT = 'project_name(p.name, p.folder)';

  /** Önce tarihi yakın olan, aynı günde öncelikli olan; tarihsizler sonda. */
  const TASK_ORDER = 't.due IS NULL, t.due, t.priority DESC, t.created_at';

  /** Yayınlar, ortamın güncel adıyla; ortam silinmişse silindiği andaki adıyla (environment). */
  const RELEASES = 'SELECT r.*, COALESCE(e.name, r.environment_name) AS environment FROM releases r LEFT JOIN environments e ON e.id = r.environment_id';

  class Repository {
    constructor(db) { this.db = db; }

    // ---- Ayarlar
    setting(key) {
      return this.db.value('SELECT value FROM settings WHERE key = ?', [key]) ?? DEFAULTS[key];
    }

    setSetting(key, value) {
      this.db.run(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        [key, String(value)]);
    }

    /** Kasanın işlem yapılmadan açık kalabileceği süre (ms). */
    autoLockLimit() { return Number(this.setting('autoLockMinutes')) * 60000 || Infinity; }

    ignoredFolders() {
      return new Set(this.setting('ignored').split(',').map((name) => name.trim().toLowerCase()).filter(Boolean));
    }

    meals() { return JSON.parse(this.setting('meals')); }

    saveMeals(days) { this.setSetting('meals', JSON.stringify(days)); }

    // ---- Projeler
    /** Genel, sabitlenenler, diğerleri. Grup içinde kullanıcının sırası geçerlidir; sıralanmamış olanlar sona, ada göre gelir. */
    projects() {
      const tags = Map.groupBy(this.db.all('SELECT project_id, tag FROM project_tags ORDER BY tag'), (row) => row.project_id);
      return this.db.all('SELECT * FROM projects')
        .map((row) => ({ ...row, name: WN.projectName(row.name, row.folder), tags: (tags.get(row.id) ?? []).map((tag) => tag.tag) }))
        .sort((a, b) =>
          (b.folder === '') - (a.folder === '') ||
          b.pinned - a.pinned ||
          (a.position ?? Infinity) - (b.position ?? Infinity) || // ikisi de sırasızsa NaN: ada geçilir
          a.name.localeCompare(b.name, locale, { numeric: true, sensitivity: 'base' }));
    }

    project(id) { return this.projects().find((project) => project.id === id) ?? null; }

    addProject(folder, name) {
      const id = newId();
      this.db.run(
        'INSERT INTO projects (id, folder, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [id, folder, name, now(), now()]);
      return id;
    }

    updateProject(id, { folder, name, description, status, pinned, archived, tags }) {
      this.db.transaction(() => {
        // Yeniden bağlanan klasör için otomatik açılmış boş kayıt varsa yerini bırakır.
        for (const other of this.db.all('SELECT id FROM projects WHERE folder = ? AND id <> ?', [folder, id])) {
          if (!this.isEmpty(other.id)) throw new WN.UserError(t('Bu klasör, içinde kayıt olan başka bir projeye bağlı.'));
          this.db.run('DELETE FROM projects WHERE id = ?', [other.id]);
        }
        // Sabitleme değişince proje öbür gruba geçer; eski grubundaki sırası orada anlamsızdır.
        this.db.run(
          `UPDATE projects SET folder = ?1, name = ?2, description = ?3, status = ?4, position = CASE WHEN pinned = ?5 THEN position END,
             pinned = ?5, archived = ?6, updated_at = ?7 WHERE id = ?8`,
          [folder, name, description, status, pinned ? 1 : 0, archived ? 1 : 0, now(), id]);
        this.db.run('DELETE FROM project_tags WHERE project_id = ?', [id]);
        for (const tag of new Set(tags)) this.db.run('INSERT INTO project_tags (project_id, tag) VALUES (?, ?)', [id, tag]);
      });
    }

    /** logo: WN.logo'nun küçülttüğü PNG ya da ''. */
    setProjectLogo(id, logo) { this.db.run('UPDATE projects SET logo = ?, updated_at = ? WHERE id = ?', [logo, now(), id]); }

    /**
     * Projeyi kendi grubunda (sabitlenenler ya da diğerleri) taşır. shown: grubun listede görünen projeleri, yeni sırayla.
     * Listede görünmeyenler (arşivdekiler, süzülenler) yerinde kalır.
     */
    moveProject(id, shown) {
      const { pinned } = this.project(id);
      const order = this.projects().filter((project) => project.folder !== '' && project.pinned === pinned && project.id !== id).map((project) => project.id);
      const index = shown.indexOf(id);
      order.splice(index > 0 ? order.indexOf(shown[index - 1]) + 1 : order.indexOf(shown[1]), 0, id);
      this.db.transaction(() => order.forEach((other, position) => this.db.run('UPDATE projects SET position = ? WHERE id = ?', [position, other])));
    }

    deleteProject(id) { this.db.run('DELETE FROM projects WHERE id = ?', [id]); }

    /** Projedeki not, bilgi kaydı, link, iş, günlük kaydı, ortam, yayın ve komut sayısı. */
    counts(projectId) {
      return this.db.get(
        `SELECT (SELECT COUNT(*) FROM notes WHERE project_id = ?1) AS notes, (SELECT COUNT(*) FROM secrets WHERE project_id = ?1) AS secrets,
           (SELECT COUNT(*) FROM links WHERE project_id = ?1) AS links, (SELECT COUNT(*) FROM tasks WHERE project_id = ?1) AS tasks,
           (SELECT COUNT(*) FROM tasks WHERE project_id = ?1 AND status <> 'done') AS openTasks,
           (SELECT COUNT(*) FROM journal WHERE project_id = ?1) AS entries, (SELECT COUNT(*) FROM environments WHERE project_id = ?1) AS environments,
           (SELECT COUNT(*) FROM releases WHERE project_id = ?1) AS releases, (SELECT COUNT(*) FROM snippets WHERE project_id = ?1) AS snippets`,
        [projectId]);
    }

    isEmpty(projectId) {
      const { notes, secrets, links, tasks, entries, environments, releases, snippets } = this.counts(projectId);
      return notes + secrets + links + tasks + entries + environments + releases + snippets === 0;
    }

    /** Diskteki klasörlerle kayıtları eşler; yeni klasörlere kayıt açar, eksik olanları bildirir. Hiçbir şeyi silmez. */
    syncProjects(folders) {
      const known = new Map(this.db.all('SELECT id, folder FROM projects').map((row) => [row.folder?.toLowerCase(), row]));
      const added = folders.filter((folder) => !known.has(folder.toLowerCase()));
      this.db.transaction(() => {
        if (!known.has('')) this.addProject('', t('Genel'));
        for (const folder of added) this.addProject(folder, folder);
        for (const folder of folders) {
          const row = known.get(folder.toLowerCase());
          if (row && row.folder !== folder) this.db.run('UPDATE projects SET folder = ? WHERE id = ?', [folder, row.id]);
        }
      });
      return { added, changed: added.length > 0 || !known.has('') };
    }

    // ---- Linkler (sıra kullanıcınındır)
    links(projectId) {
      return this.db.all('SELECT * FROM links WHERE project_id = ? ORDER BY position, created_at', [projectId]);
    }

    /** Yeni linkler, verildikleri sırayla listenin sonuna eklenir. */
    addLinks(projectId, links) {
      this.db.transaction(() => {
        let position = this.db.value('SELECT COALESCE(MAX(position), -1) FROM links WHERE project_id = ?', [projectId]);
        for (const { title, url } of links) {
          position += 1;
          this.db.run(
            'INSERT INTO links (id, project_id, title, url, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [newId(), projectId, title, url, position, now(), now()]);
        }
      });
    }

    updateLink(id, { title, url }) {
      this.db.run('UPDATE links SET title = ?, url = ?, updated_at = ? WHERE id = ?', [title, url, now(), id]);
    }

    orderLinks(ids) {
      this.db.transaction(() => ids.forEach((id, position) => this.db.run('UPDATE links SET position = ? WHERE id = ?', [position, id])));
    }

    deleteLink(id) { this.db.run('DELETE FROM links WHERE id = ?', [id]); }

    // ---- Ortamlar ve yayınlar
    /** Projenin ortamları sırasıyla; secrets: bağlı bilgi kayıtlarının kimliği, başlığı ve türü. */
    environments(projectId) {
      const secrets = Map.groupBy(this.db.all(
        `SELECT l.environment_id, s.id, s.title, s.kind FROM environment_secrets l JOIN secrets s ON s.id = l.secret_id
         WHERE s.project_id = ? ORDER BY s.title`, [projectId]), (row) => row.environment_id);
      return this.db.all('SELECT * FROM environments WHERE project_id = ? ORDER BY position, created_at', [projectId])
        .map((row) => ({ ...row, secrets: secrets.get(row.id) ?? [] }));
    }

    /** secrets: bağlanacak bilgi kayıtlarının kimlikleri. position: 0'dan başlayan sıra; verilmezse sona eklenir. */
    saveEnvironment({ id, project_id: projectId, name, url, server, secrets, position }) {
      const key = id ?? newId();
      this.db.transaction(() => {
        this.db.run(
          `INSERT INTO environments (id, project_id, name, url, server, position, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?6)
           ON CONFLICT (id) DO UPDATE SET name = excluded.name, url = excluded.url, server = excluded.server, updated_at = excluded.updated_at`,
          [key, projectId, name, url, server, now()]);
        this.db.run('DELETE FROM environment_secrets WHERE environment_id = ?', [key]);
        for (const secret of secrets) this.db.run('INSERT INTO environment_secrets (environment_id, secret_id) VALUES (?, ?)', [key, secret]);
        const order = this.environments(projectId).map((row) => row.id).filter((other) => other !== key);
        order.splice(position ?? order.length, 0, key);
        order.forEach((other, index) => this.db.run('UPDATE environments SET position = ? WHERE id = ?', [index, other]));
      });
      return key;
    }

    /** Yayın geçmişi kalır; ortamın adı yayınlara yazılır. */
    deleteEnvironment(id) {
      this.db.transaction(() => {
        this.db.run('UPDATE releases SET environment_name = (SELECT name FROM environments WHERE id = ?1) WHERE environment_id = ?1', [id]);
        this.db.run('DELETE FROM environments WHERE id = ?', [id]);
      });
    }

    /** Projenin yayınları, yeniden eskiye. */
    releases(projectId) {
      return this.db.all(`${RELEASES} WHERE r.project_id = ? ORDER BY r.day DESC, r.created_at DESC`, [projectId]);
    }

    saveRelease({ id, project_id: projectId, environment_id: environmentId, environment_name: environmentName = '', version, day, detail }) {
      const key = id ?? newId();
      this.db.run(
        `INSERT INTO releases (id, project_id, environment_id, environment_name, version, day, detail, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
         ON CONFLICT (id) DO UPDATE SET environment_id = excluded.environment_id, environment_name = excluded.environment_name,
           version = excluded.version, day = excluded.day, detail = excluded.detail, updated_at = excluded.updated_at`,
        [key, projectId, environmentId, environmentId ? '' : environmentName, version, day, detail, now()]);
      return key;
    }

    deleteRelease(id) { this.db.run('DELETE FROM releases WHERE id = ?', [id]); }

    // ---- Komut ve SQL parçaları
    snippets(projectId) { return this.db.all('SELECT * FROM snippets WHERE project_id = ?', [projectId]).sort(byTitle); }

    saveSnippet({ id, project_id: projectId, title, kind, body }) {
      const key = id ?? newId();
      this.db.run(
        `INSERT INTO snippets (id, project_id, title, kind, body, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
         ON CONFLICT (id) DO UPDATE SET title = excluded.title, kind = excluded.kind, body = excluded.body, updated_at = excluded.updated_at`,
        [key, projectId, title, kind, body, now()]);
      return key;
    }

    deleteSnippet(id) { this.db.run('DELETE FROM snippets WHERE id = ?', [id]); }

    // ---- Not şablonları (bütün projelerde aynı)
    templates() { return this.db.all('SELECT * FROM templates').sort(byTitle); }

    saveTemplate({ id, title, body }) {
      const key = id ?? newId();
      this.db.run(
        `INSERT INTO templates (id, title, body, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)
         ON CONFLICT (id) DO UPDATE SET title = excluded.title, body = excluded.body, updated_at = excluded.updated_at`,
        [key, title, body, now()]);
      return key;
    }

    deleteTemplate(id) { this.db.run('DELETE FROM templates WHERE id = ?', [id]); }

    // ---- Notlar
    notes(projectId) {
      return this.db.all('SELECT * FROM notes WHERE project_id = ? ORDER BY pinned DESC, updated_at DESC', [projectId]);
    }

    saveNote({ id, project_id: projectId, title, body, pinned }) {
      if (id) {
        this.db.run('UPDATE notes SET title = ?, body = ?, pinned = ?, updated_at = ? WHERE id = ?',
          [title, body, pinned ? 1 : 0, now(), id]);
        return id;
      }
      const created = newId();
      this.db.run(
        'INSERT INTO notes (id, project_id, title, body, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [created, projectId, title, body, pinned ? 1 : 0, now(), now()]);
      return created;
    }

    deleteNote(id) { this.db.run('DELETE FROM notes WHERE id = ?', [id]); }

    // ---- İşler
    #tasks(where, params, order = TASK_ORDER) {
      return this.db.all(
        `SELECT t.*, ${PROJECT} AS project FROM tasks t JOIN projects p ON p.id = t.project_id WHERE ${where} ORDER BY ${order}`, params);
    }

    /** Projenin bütün işleri: önce açık olanlar, sonra en son bitenler. */
    tasks(projectId) { return this.#tasks('t.project_id = ?', [projectId], `t.status = 'done', t.done_at DESC, ${TASK_ORDER}`); }

    /** Arşivdekiler dışında, bütün projelerin bitmemiş işleri. */
    openTasks() { return this.#tasks("t.status <> 'done' AND p.archived = 0", []); }

    tasksDoneSince(since) { return this.#tasks("t.status = 'done' AND p.archived = 0 AND t.done_at >= ?", [since], 't.done_at DESC'); }

    saveTask({ id, project_id: projectId, title, detail, status, priority, due, waiting_for: waitingFor, ticket, url }) {
      const values = [projectId, title, detail, status, priority ? 1 : 0, due || null, waitingFor, url, ticket];
      if (id) {
        this.db.run(
          `UPDATE tasks SET project_id = ?1, title = ?2, detail = ?3, status = ?4, priority = ?5, due = ?6, waiting_for = ?7, url = ?8, ticket = ?9,
             done_at = CASE WHEN ?4 = 'done' THEN COALESCE(done_at, ?10) END, updated_at = ?10 WHERE id = ?11`,
          [...values, now(), id]);
        return id;
      }
      const created = newId();
      this.db.run(
        `INSERT INTO tasks (project_id, title, detail, status, priority, due, waiting_for, url, ticket, done_at, created_at, updated_at, id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, CASE WHEN ?4 = 'done' THEN ?10 END, ?10, ?10, ?11)`,
        [...values, now(), created]);
      return created;
    }

    deleteTask(id) { this.db.run('DELETE FROM tasks WHERE id = ?', [id]); }

    // ---- Günlük
    /** from ile until (hariç) arasındaki günlerde yapılan yayınlar, biten işler, elle eklenen kayıtlar, eklenen ya da değişen notlar. */
    journal(from, until) {
      const range = [WN.fromDayKey(from).toISOString(), WN.fromDayKey(until).toISOString()];
      return {
        releases: this.db.all(`${RELEASES} WHERE r.day >= ? AND r.day < ?`, [from, until]),
        tasks: this.db.all("SELECT id, project_id, title, done_at FROM tasks WHERE status = 'done' AND done_at >= ? AND done_at < ?", range),
        entries: this.db.all('SELECT * FROM journal WHERE day >= ? AND day < ?', [from, until]),
        notes: this.db.all(
          `SELECT id, project_id, title, created_at, updated_at FROM notes
           WHERE (created_at >= ?1 AND created_at < ?2) OR (updated_at >= ?1 AND updated_at < ?2)`, range),
      };
    }

    saveEntry({ id, project_id: projectId, day, text }) {
      if (id) {
        this.db.run('UPDATE journal SET project_id = ?, day = ?, text = ?, updated_at = ? WHERE id = ?', [projectId, day, text, now(), id]);
        return id;
      }
      const created = newId();
      this.db.run('INSERT INTO journal (id, project_id, day, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        [created, projectId, day, text, now(), now()]);
      return created;
    }

    deleteEntry(id) { this.db.run('DELETE FROM journal WHERE id = ?', [id]); }

    // ---- Kasa
    vaultParams() {
      const row = this.db.get('SELECT * FROM vault WHERE id = 1');
      return row && {
        kdf: row.kdf, iterations: row.iterations, salt: row.salt, wrapIv: row.wrap_iv, wrappedKey: row.wrapped_key,
      };
    }

    setVaultParams({ kdf, iterations, salt, wrapIv, wrappedKey }) {
      this.db.run(
        'INSERT OR REPLACE INTO vault (id, kdf, iterations, salt, wrap_iv, wrapped_key) VALUES (1, ?, ?, ?, ?, ?)',
        [kdf, iterations, salt, wrapIv, wrappedKey]);
    }

    resetVault() {
      this.db.transaction(() => {
        this.db.run('DELETE FROM secrets');
        this.db.run('DELETE FROM vault');
      });
    }

    secretCount() { return this.db.value('SELECT COUNT(*) FROM secrets'); }

    secrets(projectId) {
      return this.db.all('SELECT * FROM secrets WHERE project_id = ?', [projectId]).sort(byTitle);
    }

    newSecretId() { return newId(); }

    /** environments: kaydın bağlanacağı ortamların kimlikleri. */
    saveSecret({ id, projectId, title, kind, url, iv, payload, environments }) {
      this.db.transaction(() => {
        this.db.run(
          `INSERT INTO secrets (id, project_id, title, kind, url, iv, payload, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET title = excluded.title, kind = excluded.kind, url = excluded.url,
             iv = excluded.iv, payload = excluded.payload, updated_at = excluded.updated_at`,
          [id, projectId, title, kind, url, iv, payload, now(), now()]);
        this.db.run('DELETE FROM environment_secrets WHERE secret_id = ?', [id]);
        for (const environment of environments) this.db.run('INSERT INTO environment_secrets (environment_id, secret_id) VALUES (?, ?)', [environment, id]);
      });
    }

    deleteSecret(id) { this.db.run('DELETE FROM secrets WHERE id = ?', [id]); }

    // ---- Özet sayfası (arşivdeki projeler sayılmaz)
    /** createdSince: grafiğin başlangıcı; oldBefore: bundan beri güncellenmeyen bilgi kayıtları listelenir. İkisi de ISO tarih. */
    overview({ createdSince, oldBefore, recentLimit = 6 }) {
      const totals = (table) => new Map(this.db.all(
        `SELECT project_id, COUNT(*) AS count, MAX(updated_at) AS last FROM ${table} GROUP BY project_id`)
        .map((row) => [row.project_id, row]));
      const created = (table) => this.db.all(
        `SELECT r.created_at FROM ${table} r JOIN projects p ON p.id = r.project_id WHERE p.archived = 0 AND r.created_at >= ?`,
        [createdSince]).map((row) => row.created_at);
      const notes = totals('notes');
      const secrets = totals('secrets');
      const others = ['journal', 'environments', 'releases', 'snippets'].map(totals);
      const tasks = new Map(this.db.all(
        "SELECT project_id, SUM(status <> 'done') AS open, SUM(status = 'done') AS done, MAX(updated_at) AS last FROM tasks GROUP BY project_id")
        .map((row) => [row.project_id, row]));
      return {
        projects: this.projects().filter((project) => !project.archived).map((project) => {
          const note = notes.get(project.id);
          const secret = secrets.get(project.id);
          const task = tasks.get(project.id);
          return {
            ...project,
            notes: note?.count ?? 0,
            secrets: secret?.count ?? 0,
            tasks: task?.open ?? 0,
            doneTasks: task?.done ?? 0,
            last: [note?.last, secret?.last, task?.last, ...others.map((rows) => rows.get(project.id)?.last)].filter(Boolean).sort().at(-1) ?? null,
          };
        }),
        recentNotes: this.db.all(
          `SELECT n.id, n.project_id, n.title, n.updated_at, ${PROJECT} AS project
           FROM notes n JOIN projects p ON p.id = n.project_id WHERE p.archived = 0 ORDER BY n.updated_at DESC LIMIT ?`, [recentLimit]),
        oldSecrets: this.db.all(
          `SELECT s.id, s.project_id, s.title, ${PROJECT} AS project
           FROM secrets s JOIN projects p ON p.id = s.project_id WHERE p.archived = 0 AND s.updated_at < ? ORDER BY s.updated_at`, [oldBefore]),
        created: { notes: created('notes'), secrets: created('secrets') },
      };
    }

    // ---- Arama (şifreli alanlar aranmaz)
    search(query, limit = 20) {
      const words = WN.terms(query);
      if (!words.length) return { projects: [], tasks: [], links: [], environments: [], snippets: [], notes: [], entries: [], releases: [], secrets: [] };
      const select = (sql, expression, order) => {
        const { where, params } = matchAll(expression, words);
        return this.db.all(`${sql} WHERE ${where} ORDER BY ${order} LIMIT ${limit}`, params);
      };
      return {
        projects: select(
          `SELECT p.id, ${PROJECT} AS name, p.folder, p.status, p.archived, p.logo FROM
             (SELECT p.*, COALESCE((SELECT group_concat(tag, ' ') FROM project_tags t WHERE t.project_id = p.id), '') AS tags
              FROM projects p) p`,
          `${PROJECT} || ' ' || COALESCE(p.folder, '') || ' ' || p.description || ' ' || p.tags`, 'p.name'),
        tasks: select(
          `SELECT t.id, t.project_id, t.title, t.detail, t.status, t.waiting_for, ${PROJECT} AS project
           FROM tasks t JOIN projects p ON p.id = t.project_id`,
          "t.title || ' ' || t.detail || ' ' || t.waiting_for || ' ' || t.ticket || ' ' || t.url", `t.status = 'done', t.done_at DESC, ${TASK_ORDER}`),
        links: select(
          `SELECT l.id, l.title, l.url, ${PROJECT} AS project FROM links l JOIN projects p ON p.id = l.project_id`,
          "l.title || ' ' || l.url", 'p.name, l.position'),
        environments: select(
          `SELECT e.id, e.project_id, e.name, e.url, e.server, ${PROJECT} AS project FROM environments e JOIN projects p ON p.id = e.project_id`,
          "e.name || ' ' || e.url || ' ' || e.server", 'p.name, e.position'),
        snippets: select(
          `SELECT s.id, s.project_id, s.title, s.kind, s.body, ${PROJECT} AS project FROM snippets s JOIN projects p ON p.id = s.project_id`,
          "s.title || ' ' || s.body", 's.title'),
        notes: select(
          `SELECT n.id, n.project_id, n.title, n.body, ${PROJECT} AS project FROM notes n JOIN projects p ON p.id = n.project_id`,
          "n.title || ' ' || n.body", 'n.updated_at DESC'),
        entries: select(
          `SELECT j.id, j.day, j.text, ${PROJECT} AS project FROM journal j JOIN projects p ON p.id = j.project_id`,
          'j.text', 'j.day DESC, j.created_at DESC'),
        releases: select(
          `SELECT r.*, ${PROJECT} AS project FROM (${RELEASES}) r JOIN projects p ON p.id = r.project_id`,
          "r.version || ' ' || r.detail", 'r.day DESC, r.created_at DESC'),
        secrets: select(
          `SELECT s.id, s.project_id, s.title, s.kind, s.url, ${PROJECT} AS project FROM secrets s JOIN projects p ON p.id = s.project_id`,
          "s.title || ' ' || s.url", 's.title'),
      };
    }
  }

  WN.Repository = Repository;
})(window.WN);
