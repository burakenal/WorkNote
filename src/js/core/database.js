/* sql.js sarmalayıcısı ve şema sürümleri. Şema değişikliği = MIGRATIONS dizisinin sonuna yeni adım. */
(function (WN) {
  'use strict';

  const { t } = WN;

  const quote = (text) => `'${text.replaceAll("'", "''")}'`;

  // 7. adımla, çalışma alanının oluşturulduğu dilde gelen hazır not şablonları. Kullanıcı değiştirip silebildiği için sonradan düzeltmek, var olan alanları etkilemez.
  const TEMPLATES = [
    ['meeting', t('Toplantı {tarih}'), [t('Katılanlar:'), '', t('Konular:'), '', t('Kararlar:'), '', t('Yapılacaklar:'), '☐ ']],
    ['release', t('Yayın kontrolü {tarih}'), [t('Sürüm:'), t('Ortam:'), '', t('Yayından önce'), t('☐ Değişiklikler test ortamında denendi'), t('☐ Veritabanı yedeği alındı'),
      t('☐ Ayar dosyaları kontrol edildi'), t('☐ İlgililere haber verildi'), '', t('Yayından sonra'), t('☐ Giriş ve ana ekranlar denendi'), t('☐ Hata kayıtlarına bakıldı'),
      t('☐ Yayın, ortamın kartına eklendi'), '', t('Sorun çıkarsa geri dönüş:')]],
    ['bug', t('Hata incelemesi {tarih}'), [t('Belirti:'), t('Ne zaman başladı:'), t('Nasıl tekrarlanır:'), '', t('Bakılanlar:'), '', t('Neden:'), t('Çözüm:'), '',
      t('☐ Düzeltme denendi'), t('☐ Bildirene dönüş yapıldı')]],
  ];

  const MIGRATIONS = [
    `
    CREATE TABLE settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE projects (
      id          TEXT PRIMARY KEY,
      folder      TEXT UNIQUE,               -- kök klasör altındaki klasör adı; '' = Genel
      name        TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'waiting', 'done')),
      pinned      INTEGER NOT NULL DEFAULT 0,
      archived    INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL
    );
    CREATE TABLE project_tags (
      project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
      tag        TEXT NOT NULL,
      PRIMARY KEY (project_id, tag)
    ) WITHOUT ROWID;
    CREATE TABLE notes (
      id         TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
      title      TEXT NOT NULL,
      body       TEXT NOT NULL DEFAULT '',
      pinned     INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX ix_notes_project ON notes (project_id, updated_at);
    CREATE TABLE vault (
      id          INTEGER PRIMARY KEY CHECK (id = 1),
      kdf         TEXT NOT NULL,
      iterations  INTEGER NOT NULL,
      salt        BLOB NOT NULL,
      wrap_iv     BLOB NOT NULL,
      wrapped_key BLOB NOT NULL
    );
    CREATE TABLE secrets (
      id         TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
      title      TEXT NOT NULL,
      kind       TEXT NOT NULL,
      url        TEXT NOT NULL DEFAULT '',
      iv         BLOB NOT NULL,
      payload    BLOB NOT NULL,              -- AES-GCM: kullanıcı adı, şifre, türe özel alanlar, ek alanlar, ek bilgi
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX ix_secrets_project ON secrets (project_id, title);
    `,
    `
    CREATE TABLE links (
      id         TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
      title      TEXT NOT NULL,
      url        TEXT NOT NULL,
      position   INTEGER NOT NULL,           -- proje özetindeki sıra
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX ix_links_project ON links (project_id, position);
    `,
    // Proje durumları altıya çıkar. Tablo silinip yeniden kurulmaz: DROP TABLE, bağlı not ve şifreleri de siler.
    `
    ALTER TABLE projects ADD COLUMN new_status TEXT NOT NULL DEFAULT 'active'
      CHECK (new_status IN ('planned', 'active', 'testing', 'live', 'waiting', 'done'));
    UPDATE projects SET new_status = status;
    ALTER TABLE projects DROP COLUMN status;
    ALTER TABLE projects RENAME COLUMN new_status TO status;
    `,
    `
    CREATE TABLE tasks (
      id          TEXT PRIMARY KEY,
      project_id  TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
      title       TEXT NOT NULL,
      detail      TEXT NOT NULL DEFAULT '',
      status      TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'waiting', 'done')),
      priority    INTEGER NOT NULL DEFAULT 0,  -- 1: öncelikli
      due         TEXT,                        -- yerel gün: 2026-12-15
      waiting_for TEXT NOT NULL DEFAULT '',    -- "Bekliyor" durumunda kimden, ne beklendiği
      url         TEXT NOT NULL DEFAULT '',    -- talep kaydının adresi
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL,
      done_at     TEXT                         -- yalnızca bitmiş işlerde dolu
    );
    CREATE INDEX ix_tasks_project ON tasks (project_id, status);
    `,
    // Günlüğe elle eklenenler. Biten işler, notlar ve commit'ler kendi yerlerinden okunur, buraya kopyalanmaz.
    `
    CREATE TABLE journal (
      id         TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
      day        TEXT NOT NULL,                -- yerel gün: 2026-12-15
      text       TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX ix_journal_day ON journal (day);
    `,
    `
    CREATE TABLE environments (
      id         TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
      name       TEXT NOT NULL,                -- Test, Canlı…
      url        TEXT NOT NULL DEFAULT '',
      server     TEXT NOT NULL DEFAULT '',
      position   INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX ix_environments_project ON environments (project_id, position);
    CREATE TABLE environment_secrets (
      environment_id TEXT NOT NULL REFERENCES environments (id) ON DELETE CASCADE,
      secret_id      TEXT NOT NULL REFERENCES secrets (id) ON DELETE CASCADE,
      PRIMARY KEY (environment_id, secret_id)
    ) WITHOUT ROWID;
    CREATE TABLE releases (
      id               TEXT PRIMARY KEY,
      project_id       TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
      environment_id   TEXT REFERENCES environments (id) ON DELETE SET NULL,
      environment_name TEXT NOT NULL DEFAULT '', -- yalnızca ortamı silinmiş yayınlarda dolu
      version          TEXT NOT NULL,
      day              TEXT NOT NULL,            -- yerel gün: 2026-12-15
      detail           TEXT NOT NULL DEFAULT '',
      created_at       TEXT NOT NULL,
      updated_at       TEXT NOT NULL
    );
    CREATE INDEX ix_releases_project ON releases (project_id, day);
    CREATE INDEX ix_releases_day ON releases (day);
    `,
    `
    CREATE TABLE snippets (
      id         TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
      title      TEXT NOT NULL,
      kind       TEXT NOT NULL,                -- command, sql
      body       TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX ix_snippets_project ON snippets (project_id);
    CREATE TABLE templates (                   -- not şablonları; bütün projelerde aynı
      id         TEXT PRIMARY KEY,
      title      TEXT NOT NULL,                -- {tarih} ve {proje} (İngilizcede {date} ve {project}) yeni notta dolar
      body       TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    ${TEMPLATES.map(([id, title, lines]) => `INSERT INTO templates VALUES ('${id}', ${quote(title)}, ${quote(lines.join('\n'))},
      strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));`).join('\n')}
    `,
    // Küçültülmüş PNG, data: adresi olarak; '' = logo yok.
    `
    ALTER TABLE projects ADD COLUMN logo TEXT NOT NULL DEFAULT '';
    `,
    // Menüdeki sıra, sabitlenenlerde ve diğerlerinde ayrı ayrı; NULL = kullanıcı henüz sıralamadı.
    `
    ALTER TABLE projects ADD COLUMN position INTEGER;
    `,
    // Tablolar değişmez. Bilgi kayıtlarının şifreli bölümüne türe özel alanlar (fields) eklendi; eski WorkNote.html kaydı düzenlerken bunları silerdi, sürüm numarası onu durdurur.
    '',
    // Elle yazılan talep numarası, başında # olmadan; '' = talep linkindeki numara kullanılır.
    `
    ALTER TABLE tasks ADD COLUMN ticket TEXT NOT NULL DEFAULT '';
    `,
    // Tablolar değişmez. Şifreli bölüme ad-değer satırları (extras) eklendi; eski WorkNote.html kaydı düzenlerken bunları silerdi, sürüm numarası onu durdurur.
    '',
  ];

  let engine = null;

  async function loadEngine() {
    if (!engine) {
      const encoded = document.getElementById('sqlite-wasm').textContent.trim();
      const wasmBinary = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
      engine = await window.initSqlJs({ wasmBinary });
    }
    return engine;
  }

  class Database {
    #db;

    constructor(db) {
      this.#db = db;
      this.#configure();
    }

    /** bytes verilmezse boş veritabanı açar. Her iki durumda da şemayı güncel sürüme getirir. */
    static async open(bytes) {
      const SQL = await loadEngine();
      let database;
      try {
        database = new Database(new SQL.Database(bytes));
        if (bytes && database.value('PRAGMA quick_check') !== 'ok') throw new Error('quick_check');
      } catch {
        throw new WN.UserError(t('Veritabanı dosyası okunamadı ya da bozuk. .worknote/backups klasöründeki son yedeği worknote.db adıyla geri koyabilirsiniz.'));
      }
      database.#migrate();
      return database;
    }

    // export() bağlantıyı kapatıp yeniden açar; PRAGMA'lar ve özel fonksiyonlar her seferinde yeniden kurulmalıdır.
    #configure() {
      this.#db.run('PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;');
      this.#db.create_function('fold', (value) => WN.fold(value));
      this.#db.create_function('project_name', (name, folder) => WN.projectName(name, folder));
    }

    #migrate() {
      const version = this.value('PRAGMA user_version');
      if (version > MIGRATIONS.length) {
        throw new WN.UserError(t('Bu çalışma alanı daha yeni bir WorkNote sürümüyle oluşturulmuş. WorkNote.html dosyanızı güncelleyin.'));
      }
      for (let next = version; next < MIGRATIONS.length; next += 1) {
        this.transaction(() => {
          this.#db.exec(MIGRATIONS[next]);
          this.#db.exec(`PRAGMA user_version = ${next + 1}`);
        });
      }
    }

    run(sql, params = []) { this.#db.run(sql, params); }

    all(sql, params = []) {
      const statement = this.#db.prepare(sql);
      try {
        statement.bind(params);
        const rows = [];
        while (statement.step()) rows.push(statement.getAsObject());
        return rows;
      } finally {
        statement.free();
      }
    }

    get(sql, params) { return this.all(sql, params)[0] ?? null; }

    value(sql, params) {
      const row = this.get(sql, params);
      return row ? Object.values(row)[0] : null;
    }

    transaction(work) {
      this.#db.run('BEGIN');
      try {
        const result = work();
        this.#db.run('COMMIT');
        return result;
      } catch (error) {
        this.#db.run('ROLLBACK');
        throw error;
      }
    }

    export() {
      const bytes = this.#db.export();
      this.#configure();
      return bytes;
    }

    close() { this.#db.close(); }
  }

  WN.Database = Database;
})(window.WN);
