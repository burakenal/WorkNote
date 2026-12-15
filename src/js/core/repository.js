/* Uygulamanın tüm SQL'i burada. Arayüz katmanı doğrudan sorgu yazmaz. */
(function (WN) {
  'use strict';

  const now = () => new Date().toISOString();
  const newId = () => crypto.randomUUID();

  const DEFAULTS = {
    name: 'Çalışma alanım',
    logo: '', // küçültülmüş PNG, data: adresi olarak
    rootPath: '',
    autoLockMinutes: '5',
    ignored: 'node_modules, bin, obj, packages, dist, System Volume Information',
  };

  /** Her arama sözcüğü ifadede geçmeli (AND). */
  function matchAll(expression, words) {
    return {
      where: words.map(() => `fold(${expression}) LIKE ? ESCAPE '\\'`).join(' AND '),
      params: words.map((word) => `%${word.replace(/[\\%_]/g, '\\$&')}%`),
    };
  }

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

    ignoredFolders() {
      return new Set(this.setting('ignored').split(',').map((name) => name.trim().toLowerCase()).filter(Boolean));
    }

    // ---- Projeler
    projects() {
      const tags = Map.groupBy(this.db.all('SELECT project_id, tag FROM project_tags ORDER BY tag'), (row) => row.project_id);
      return this.db.all('SELECT * FROM projects')
        .map((row) => ({ ...row, tags: (tags.get(row.id) ?? []).map((tag) => tag.tag) }))
        .sort((a, b) =>
          (b.folder === '') - (a.folder === '') ||
          b.pinned - a.pinned ||
          a.name.localeCompare(b.name, 'tr', { numeric: true, sensitivity: 'base' }));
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
          if (!this.isEmpty(other.id)) throw new WN.UserError('Bu klasör, içinde kayıt olan başka bir projeye bağlı.');
          this.db.run('DELETE FROM projects WHERE id = ?', [other.id]);
        }
        this.db.run(
          `UPDATE projects SET folder = ?, name = ?, description = ?, status = ?, pinned = ?, archived = ?, updated_at = ?
           WHERE id = ?`,
          [folder, name, description, status, pinned ? 1 : 0, archived ? 1 : 0, now(), id]);
        this.db.run('DELETE FROM project_tags WHERE project_id = ?', [id]);
        for (const tag of new Set(tags)) this.db.run('INSERT INTO project_tags (project_id, tag) VALUES (?, ?)', [id, tag]);
      });
    }

    deleteProject(id) { this.db.run('DELETE FROM projects WHERE id = ?', [id]); }

    /** Projedeki not ve şifre kaydı sayısı. */
    counts(projectId) {
      return this.db.get(
        'SELECT (SELECT COUNT(*) FROM notes WHERE project_id = ?1) AS notes, (SELECT COUNT(*) FROM secrets WHERE project_id = ?1) AS secrets',
        [projectId]);
    }

    isEmpty(projectId) {
      const { notes, secrets } = this.counts(projectId);
      return notes + secrets === 0;
    }

    /** Diskteki klasörlerle kayıtları eşler; yeni klasörlere kayıt açar, eksik olanları bildirir. Hiçbir şeyi silmez. */
    syncProjects(folders) {
      const known = new Map(this.db.all('SELECT id, folder FROM projects').map((row) => [row.folder?.toLowerCase(), row]));
      const added = folders.filter((folder) => !known.has(folder.toLowerCase()));
      this.db.transaction(() => {
        if (!known.has('')) this.addProject('', 'Genel');
        for (const folder of added) this.addProject(folder, folder);
        for (const folder of folders) {
          const row = known.get(folder.toLowerCase());
          if (row && row.folder !== folder) this.db.run('UPDATE projects SET folder = ? WHERE id = ?', [folder, row.id]);
        }
      });
      return { added, changed: added.length > 0 || !known.has('') };
    }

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
      return this.db.all('SELECT * FROM secrets WHERE project_id = ?', [projectId])
        .sort((a, b) => a.title.localeCompare(b.title, 'tr', { numeric: true, sensitivity: 'base' }));
    }

    newSecretId() { return newId(); }

    saveSecret({ id, projectId, title, kind, url, iv, payload }) {
      this.db.run(
        `INSERT INTO secrets (id, project_id, title, kind, url, iv, payload, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET title = excluded.title, kind = excluded.kind, url = excluded.url,
           iv = excluded.iv, payload = excluded.payload, updated_at = excluded.updated_at`,
        [id, projectId, title, kind, url, iv, payload, now(), now()]);
    }

    deleteSecret(id) { this.db.run('DELETE FROM secrets WHERE id = ?', [id]); }

    // ---- Özet sayfası (arşivdeki projeler sayılmaz)
    /** createdSince: grafiğin başlangıcı; oldBefore: bundan beri güncellenmeyen şifre kayıtları listelenir. İkisi de ISO tarih. */
    overview({ createdSince, oldBefore, recentLimit = 6 }) {
      const totals = (table) => new Map(this.db.all(
        `SELECT project_id, COUNT(*) AS count, MAX(updated_at) AS last FROM ${table} GROUP BY project_id`)
        .map((row) => [row.project_id, row]));
      const created = (table) => this.db.all(
        `SELECT r.created_at FROM ${table} r JOIN projects p ON p.id = r.project_id WHERE p.archived = 0 AND r.created_at >= ?`,
        [createdSince]).map((row) => row.created_at);
      const notes = totals('notes');
      const secrets = totals('secrets');
      return {
        projects: this.projects().filter((project) => !project.archived).map((project) => {
          const note = notes.get(project.id);
          const secret = secrets.get(project.id);
          return {
            ...project,
            notes: note?.count ?? 0,
            secrets: secret?.count ?? 0,
            last: [note?.last, secret?.last].filter(Boolean).sort().at(-1) ?? null,
          };
        }),
        recentNotes: this.db.all(
          `SELECT n.id, n.project_id, n.title, n.updated_at, p.name AS project
           FROM notes n JOIN projects p ON p.id = n.project_id WHERE p.archived = 0 ORDER BY n.updated_at DESC LIMIT ?`, [recentLimit]),
        oldSecrets: this.db.all(
          `SELECT s.id, s.project_id, s.title, p.name AS project
           FROM secrets s JOIN projects p ON p.id = s.project_id WHERE p.archived = 0 AND s.updated_at < ? ORDER BY s.updated_at`, [oldBefore]),
        created: { notes: created('notes'), secrets: created('secrets') },
      };
    }

    // ---- Arama (şifreli alanlar aranmaz)
    search(query, limit = 20) {
      const words = WN.terms(query);
      if (!words.length) return { projects: [], notes: [], secrets: [] };
      const select = (sql, expression, order) => {
        const { where, params } = matchAll(expression, words);
        return this.db.all(`${sql} WHERE ${where} ORDER BY ${order} LIMIT ${limit}`, params);
      };
      return {
        projects: select(
          `SELECT p.id, p.name, p.folder, p.archived FROM
             (SELECT p.*, COALESCE((SELECT group_concat(tag, ' ') FROM project_tags t WHERE t.project_id = p.id), '') AS tags
              FROM projects p) p`,
          "p.name || ' ' || COALESCE(p.folder, '') || ' ' || p.description || ' ' || p.tags", 'p.name'),
        notes: select(
          'SELECT n.id, n.project_id, n.title, n.body, p.name AS project FROM notes n JOIN projects p ON p.id = n.project_id',
          "n.title || ' ' || n.body", 'n.updated_at DESC'),
        secrets: select(
          'SELECT s.id, s.project_id, s.title, s.url, p.name AS project FROM secrets s JOIN projects p ON p.id = s.project_id',
          "s.title || ' ' || s.url", 's.title'),
      };
    }
  }

  WN.Repository = Repository;
})(window.WN);
