/* Klasör tanıtıcıları yalnızca bu tarayıcıda (IndexedDB) saklanır; HTML dosyasına ve çalışma alanına yazılmaz. */
(function (WN) {
  'use strict';

  const request = (req) => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  /** Tek tablolu IndexedDB veritabanı. Her işlem bağlantısını kapatır; başka sekmeleri bekletmez. */
  function handleStore(database, store, keyPath) {
    async function run(mode, work) {
      const opening = indexedDB.open(database, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(store, { keyPath });
      const db = await request(opening);
      try {
        return await request(work(db.transaction(store, mode).objectStore(store)));
      } finally {
        db.close();
      }
    }
    return {
      all: () => run('readonly', (table) => table.getAll()),
      get: (key) => run('readonly', (table) => table.get(key)),
      put: (row) => run('readwrite', (table) => table.put(row)),
      remove: (key) => run('readwrite', (table) => table.delete(key)),
    };
  }

  // ---- Son açılan çalışma alanları: klasör, ad ve logo
  const workspaces = handleStore('worknote', 'workspaces', 'id');

  async function all() {
    return (await workspaces.all()).sort((a, b) => b.openedAt - a.openedAt);
  }

  /** Aynı klasör zaten listedeyse kaydını günceller. */
  async function remember(handle, name, logo) {
    let existing = null;
    for (const row of await all()) {
      if (await row.handle.isSameEntry(handle)) { existing = row; break; }
    }
    const row = { ...(existing ?? { id: crypto.randomUUID() }), handle, name, logo, openedAt: Date.now() };
    await workspaces.put(row);
    return row;
  }

  WN.recents = { all, remember, update: workspaces.put, forget: workspaces.remove };

  // ---- Projelerin kaynak klasörleri. Kaynak kodu herkeste başka yerde durabildiği için çalışma alanıyla taşınmaz.
  // Ayrı veritabanı: "worknote"un sürümü artsaydı eski WorkNote.html kopyaları son çalışma alanlarını okuyamazdı.
  const sources = handleStore('worknote-sources', 'sources', 'project');

  WN.sources = {
    /** Proje kimliği → klasör tanıtıcısı. */
    all: async () => new Map((await sources.all()).map((row) => [row.project, row.handle])),
    /** Elle yazılan tam yol, aynı klasör yeniden seçilirse kalır; başka klasörde geçersizdir. */
    async set(project, handle) {
      const row = await sources.get(project);
      const same = row && await row.handle.isSameEntry(handle);
      await sources.put({ project, handle, path: same ? row.path : undefined });
    },
    clear: sources.remove,
    /** Klasörün kullanıcının yazdığı tam yolu; yazılmadıysa boş. Tarayıcı yolu kendisi bildirmez. */
    path: async (project) => (await sources.get(project))?.path ?? '',
    setPath: async (project, path) => sources.put({ ...await sources.get(project), path }),
  };

  // ---- WorkNote'un kendi klasörü; yeni sürüm uyarısı açıksa durur.
  const home = handleStore('worknote-home', 'home', 'id');

  WN.homeFolder = {
    get: async () => (await home.get('home'))?.handle ?? null,
    set: (handle) => home.put({ id: 'home', handle }),
    clear: () => home.remove('home'),
  };
})(window.WN);
