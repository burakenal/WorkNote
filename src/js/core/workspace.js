/*
 * Çalışma alanı = kullanıcının seçtiği kök klasör + içindeki .worknote klasörü.
 *
 *   <kök>/.worknote/worknote.db      tüm kayıtlar
 *   <kök>/.worknote/index.json       dosya adı indeksi (silinirse yeniden üretilir)
 *   <kök>/.worknote/backups/*.db     kayıttan önce alınan yedekler
 */
(function (WN) {
  'use strict';

  const { t } = WN;

  const DATA_DIR = '.worknote';
  const DB_FILE = 'worknote.db';
  const INDEX_FILE = 'index.json';
  const BACKUP_DIR = 'backups';
  const BACKUP_NAME = /^worknote-(\d{8})-(\d{9})\.db$/;
  const KEEP_RECENT = 20;
  const KEEP_DAYS = 30;
  const SPARSE_BACKUP = 30 * 60 * 1000;
  const MAX_FILES_PER_PROJECT = 20000;
  const INDEX_MAX_AGE = 6 * 60 * 60 * 1000;

  /** Saklanacaklar: son 20 yedek + son 30 farklı günün her birinin en yenisi. Gerisi silinir. */
  function backupsToDelete(names) {
    const sorted = names.filter((name) => BACKUP_NAME.test(name)).sort().reverse();
    const keep = new Set(sorted.slice(0, KEEP_RECENT));
    const days = new Set();
    for (const name of sorted) {
      const day = BACKUP_NAME.exec(name)[1];
      if (days.has(day) || days.size >= KEEP_DAYS) continue;
      days.add(day);
      keep.add(name);
    }
    return sorted.filter((name) => !keep.has(name));
  }

  async function readBytes(handle) {
    const file = await handle.getFile();
    return { bytes: new Uint8Array(await file.arrayBuffer()), stamp: stampOf(file) };
  }

  const stampOf = (file) => `${file.lastModified}:${file.size}`;

  class Workspace {
    #dirty = false;
    #running = null;
    #stamp = null;
    #force = false;
    #backupDue = false;
    #lastBackup = 0;
    #scan = null;

    constructor(root, dataDir, db) {
      this.root = root;
      this.dataDir = dataDir;
      this.vault = new WN.Vault();
      this.missing = new Set();
      this.index = { scannedAt: 0, folders: {}, truncated: [] };
      this.history = { loaded: false, commits: [], sources: 0, waiting: [], failed: [] };
      this.state = { kind: 'saved', at: null, error: null };
      this.onState = () => {};
      this.onIndex = () => {};
      this.#use(db);
    }

    #use(db) {
      this.db?.close();
      this.db = db;
      this.repo = new WN.Repository(db);
    }

    #resumeVault() { return this.vault.resume(this.repo.vaultParams(), this.repo.autoLockLimit()); }

    // ---- Açma / kurma
    static async exists(root) {
      const dir = await WN.files.optional(root.getDirectoryHandle(DATA_DIR));
      const file = dir && await WN.files.optional(dir.getFileHandle(DB_FILE));
      return !!file && (await file.getFile()).size > 0;
    }

    static async open(root) {
      const dir = await root.getDirectoryHandle(DATA_DIR);
      const { bytes, stamp } = await readBytes(await dir.getFileHandle(DB_FILE));
      const workspace = new Workspace(root, dir, await WN.Database.open(bytes));
      workspace.#stamp = stamp;
      await workspace.#resumeVault();
      await workspace.#start();
      return workspace;
    }

    static async create(root, { name, rootPath, password }) {
      const dir = await root.getDirectoryHandle(DATA_DIR, { create: true });
      const workspace = new Workspace(root, dir, await WN.Database.open(null));
      workspace.repo.setSetting('name', name);
      workspace.repo.setSetting('rootPath', rootPath);
      if (password) workspace.repo.setVaultParams(await workspace.vault.create(password));
      await workspace.#start();
      if (!(await workspace.save())) throw workspace.state.error;
      return workspace;
    }

    async #start() {
      await this.#loadIndex();
      const { changed } = await this.syncFolders();
      if (changed && this.#stamp) await this.save();
    }

    /** Kök klasördeki proje klasörleri (gizli ve yok sayılanlar hariç). */
    static async projectFolders(root, ignored) {
      const entries = await WN.files.list(root);
      return entries
        .filter((entry) => entry.kind === 'directory' && !WN.files.isIgnored(entry.name, ignored))
        .map((entry) => entry.name);
    }

    async syncFolders() {
      const folders = await Workspace.projectFolders(this.root, this.repo.ignoredFolders());
      const result = this.repo.syncProjects(folders);
      const present = new Set(folders);
      this.missing = new Set(
        this.repo.projects().filter((project) => project.folder !== '' && !present.has(project.folder)).map((project) => project.id));
      this.folders = folders;
      return result;
    }

    async createProjectFolder(name) {
      if (/[\\/:*?"<>|]/.test(name) || /[. ]$/.test(name)) {
        throw new WN.UserError(t('Klasör adında \\ / : * ? " < > | kullanılamaz; ad nokta veya boşlukla bitemez.'));
      }
      if (WN.files.isIgnored(name, this.repo.ignoredFolders())) {
        throw new WN.UserError(t('Bu ad yok sayılan klasörler arasında. Başka bir ad seçin.'));
      }
      if (this.folders.some((folder) => folder.toLowerCase() === name.toLowerCase())) {
        throw new WN.UserError(t('Bu adda bir klasör zaten var.'));
      }
      await this.root.getDirectoryHandle(name, { create: true });
      await this.syncFolders();
      return this.repo.projects().find((project) => project.folder === name).id;
    }

    // ---- Kaydetme
    get busy() { return this.#dirty || this.#running !== null; }

    /**
     * Bellekteki veritabanını diske yazar. Başarıda true döner; hata onState ile bildirilir.
     * sparse: son yedek yeniyse bu kayıt için yedek alınmaz. İş işaretlemek gibi sık ve geri alınabilir
     * değişiklikler içindir; yoksa son 20 yedek birkaç dakikada dolar. Silmede kullanılmaz.
     */
    save({ force = false, sparse = false } = {}) {
      this.#dirty = true;
      this.#force ||= force;
      this.#backupDue ||= !sparse;
      this.#running ??= this.#flush();
      return this.#running;
    }

    async #flush() {
      try {
        while (this.#dirty) {
          this.#setState('saving');
          this.#dirty = false;
          await this.#writeOnce();
        }
        this.#setState('saved');
        return true;
      } catch (error) {
        this.#dirty = true;
        this.#backupDue = true;
        this.#setState('error', error);
        return false;
      } finally {
        this.#running = null;
      }
    }

    async #writeOnce() {
      const backupDue = this.#backupDue || Date.now() - this.#lastBackup > SPARSE_BACKUP;
      this.#backupDue = false; // yazarken gelen yeni istek kendi yedeğini alsın
      const handle = await WN.files.optional(this.dataDir.getFileHandle(DB_FILE));
      if (handle) {
        const current = await readBytes(handle);
        if (current.stamp !== this.#stamp && !this.#force) {
          throw new WN.ConflictError(t('Veritabanı başka bir sekmede veya bilgisayarda değiştirilmiş.'));
        }
        if (current.bytes.length && (backupDue || this.#force)) await this.#backup(current.bytes);
      }
      const file = await WN.files.write(this.dataDir, DB_FILE, this.db.export());
      this.#stamp = stampOf(file);
      this.#force = false;
    }

    #setState(kind, error = null) {
      this.state = { kind, error, at: kind === 'saved' ? new Date() : this.state.at };
      this.onState(this.state);
    }

    /** Diskteki dosya bizim son yazdığımızdan farklı mı? */
    async changedOutside() {
      if (this.busy) return false;
      const handle = await WN.files.optional(this.dataDir.getFileHandle(DB_FILE));
      return !!handle && stampOf(await handle.getFile()) !== this.#stamp;
    }

    /** Bellektekini bırakıp diskteki sürümü yükler. Ana parola değişmişse kasa kilitlenir. */
    async reload() {
      const { bytes, stamp } = await readBytes(await this.dataDir.getFileHandle(DB_FILE));
      this.#use(await WN.Database.open(bytes));
      this.#stamp = stamp;
      this.#dirty = false;
      await this.#resumeVault();
      await this.syncFolders();
      this.#setState('saved');
    }

    // ---- Yedekler
    async #backup(bytes) {
      const dir = await this.dataDir.getDirectoryHandle(BACKUP_DIR, { create: true });
      await WN.files.write(dir, `worknote-${WN.stamp()}.db`, bytes);
      const names = (await WN.files.list(dir)).map((entry) => entry.name);
      for (const name of backupsToDelete(names)) await dir.removeEntry(name);
      this.#lastBackup = Date.now();
    }

    async backups() {
      const dir = await WN.files.optional(this.dataDir.getDirectoryHandle(BACKUP_DIR));
      if (!dir) return [];
      const handles = (await WN.files.list(dir)).filter((entry) => BACKUP_NAME.test(entry.name)).reverse();
      return Promise.all(handles.map(async (handle) => {
        const file = await handle.getFile();
        const [, day, clock] = BACKUP_NAME.exec(handle.name);
        const date = new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6), +clock.slice(0, 2), +clock.slice(2, 4), +clock.slice(4, 6));
        return { handle, name: handle.name, date, size: file.size };
      }));
    }

    /** Yedeği geri yükler. Şu anki durum da önce yedeklenir. Yedekteki ana parola farklıysa kasa kilitlenir. */
    async restore(backup) {
      const { bytes } = await readBytes(backup.handle);
      const db = await WN.Database.open(bytes);
      this.#use(db);
      await this.#resumeVault();
      await this.syncFolders();
      return this.save();
    }

    // ---- Kaynak kod (yalnızca okunur)
    /** Projenin seçilmiş kaynak klasöründeki depolar. Klasör seçilmemişse null; hiçbir klasör kendiliğinden taranmaz. */
    async repositories(projectId) {
      const handle = (await WN.sources.all()).get(projectId);
      if (!handle) return null;
      const allowed = await WN.files.hasPermission(handle, 'read');
      return { handle, allowed, found: allowed ? await WN.git.repositories(handle, this.repo.ignoredFolders()) : [] };
    }

    /**
     * Projelerden kaynak klasörü seçilmiş olanların depolarını read(depolar, proje) ile okur; rows, dönen satırların hepsidir.
     * sources: klasörü seçilmiş proje sayısı, waiting: tarayıcının yeniden izin istediği projeler, failed: klasörü okunamayanlar.
     * Biri diğerlerini etkilemez.
     */
    async #readSources(projects, read) {
      const sources = await WN.sources.all();
      const chosen = projects.filter((project) => sources.has(project.id));
      const waiting = [];
      const failed = [];
      const rows = await Promise.all(chosen.map(async (project) => {
        const handle = sources.get(project.id);
        try {
          if (!(await WN.files.hasPermission(handle, 'read'))) { waiting.push({ project, handle }); return []; }
          return await read(await WN.git.repositories(handle, this.repo.ignoredFolders()), project);
        } catch (error) {
          console.warn(`Kaynak klasörü okunamadı: ${project.name}`, error);
          failed.push({ project, error });
          return [];
        }
      }));
      return { sources: chosen.length, waiting, failed, rows: rows.flat() };
    }

    /** Commit'leri okuyup history'ye koyar; saklanmaz. */
    async readHistory() {
      const { rows, ...state } = await this.#readSources(this.repo.projects(), async (repositories, project) =>
        (await WN.git.allCommits(repositories)).map((commit) => ({ ...commit, project_id: project.id })));
      // Aynı depoyu iki proje gösteriyorsa commit ilk projede sayılır.
      const seen = new Set();
      this.history = { loaded: true, ...state, commits: rows.filter(({ hash }) => !seen.has(hash) && seen.add(hash)) };
      return this.history;
    }

    /** Arşivdekiler dışındaki projelerde push edilmemiş commit'i olan depolar. rows: { project, repository, count, branches }. */
    readUnpushed() {
      return this.#readSources(this.repo.projects().filter((project) => !project.archived), async (repositories, project) => {
        const rows = await Promise.all(repositories.map(async ({ name, git }) => ({ project, repository: name, ...await WN.git.unpushed(git) })));
        return rows.filter(({ count }) => count);
      });
    }

    // ---- Dosya adı indeksi
    async #loadIndex() {
      const handle = await WN.files.optional(this.dataDir.getFileHandle(INDEX_FILE));
      if (!handle) return;
      try {
        const index = JSON.parse(await (await handle.getFile()).text());
        if (index.version === 1) this.index = index;
      } catch {
        // Bozuk indeks önemsizdir; sıradaki taramada yeniden yazılır.
      }
    }

    get scanning() { return this.#scan !== null; }

    get indexStale() {
      return Date.now() - this.index.scannedAt > INDEX_MAX_AGE || this.folders.some((folder) => !(folder in this.index.folders));
    }

    stopScan() { this.#scan?.abort(); }

    async scan() {
      if (this.#scan) return;
      const controller = new AbortController();
      this.#scan = controller;
      this.onIndex();
      try {
        const ignored = this.repo.ignoredFolders();
        const next = { version: 1, scannedAt: Date.now(), folders: {}, truncated: [] };
        next.folders[''] = (await WN.files.list(this.root)).filter((entry) => entry.kind === 'file').map((entry) => entry.name);
        for (const folder of this.folders) {
          const directory = await WN.files.optional(this.root.getDirectoryHandle(folder));
          if (!directory) continue;
          const { paths, truncated } = await WN.files.walk(directory, {
            ignored, limit: MAX_FILES_PER_PROJECT, signal: controller.signal,
          });
          next.folders[folder] = paths;
          if (truncated) next.truncated.push(folder);
        }
        this.index = next;
        await WN.files.write(this.dataDir, INDEX_FILE, JSON.stringify(next));
      } finally {
        this.#scan = null;
        this.onIndex();
      }
    }

    searchFiles(query, limit = 30) {
      const words = WN.terms(query);
      if (!words.length) return [];
      const projects = new Map(this.repo.projects().map((project) => [project.folder, project]));
      const byName = [];
      const byPath = [];
      for (const [folder, paths] of Object.entries(this.index.folders)) {
        const project = projects.get(folder);
        if (!project) continue;
        for (const path of paths) {
          const folded = WN.fold(path);
          if (!words.every((word) => folded.includes(word))) continue;
          const name = folded.slice(folded.lastIndexOf('/') + 1);
          (words.every((word) => name.includes(word)) ? byName : byPath).push({ project, path });
          if (byName.length >= limit) return byName;
        }
      }
      return [...byName, ...byPath].slice(0, limit);
    }

    /** Metin dosyalarının içinde canlı arar. Sonuçlar hiçbir yere yazılmaz (dosyalarda açık şifre olabilir). */
    async searchContents(query, { signal, onHit, limit = 50, maxSize = 1024 * 1024 }) {
      const words = WN.terms(query);
      const projects = new Map(this.repo.projects().map((project) => [project.folder, project]));
      let hits = 0;
      for (const [folder, paths] of Object.entries(this.index.folders)) {
        const project = projects.get(folder);
        if (!project) continue;
        for (const path of paths) {
          if (signal.aborted) return;
          if (WN.files.previewKind(path) !== 'text') continue;
          let text = null;
          try {
            const handle = await WN.files.fileAt(this.root, [...(folder ? [folder] : []), ...path.split('/')]);
            const file = await handle.getFile();
            if (file.size <= maxSize) text = WN.files.decodeText(new Uint8Array(await file.arrayBuffer()));
          } catch {
            continue; // taranırken silinen ya da kilitli dosya
          }
          if (!text || signal.aborted) continue;
          const lines = text.split(/\r?\n/);
          const line = lines.findIndex((value) => { const folded = WN.fold(value); return words.every((word) => folded.includes(word)); });
          if (line < 0) continue;
          onHit({ project, path, line: line + 1, text: lines[line].trim().slice(0, 200) });
          hits += 1;
          if (hits >= limit) return;
        }
      }
    }

    /** Windows'ta açılabilecek tam yol; kök yol girilmemişse göreli yol döner. */
    fullPath(project, parts) {
      const root = this.repo.setting('rootPath').replace(/[\\/]+$/, '');
      const separator = root.startsWith('/') ? '/' : '\\';
      const segments = [...(project.folder ? [project.folder] : []), ...parts];
      return { path: [...(root ? [root] : []), ...segments].join(separator), absolute: !!root };
    }
  }

  Workspace.backupsToDelete = backupsToDelete;
  Workspace.DATA_DIR = DATA_DIR;
  WN.Workspace = Workspace;
})(window.WN);
