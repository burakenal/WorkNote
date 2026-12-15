/* Son açılan çalışma alanları. Klasör tanıtıcısı, ad ve logo yalnızca bu tarayıcıda (IndexedDB) saklanır, HTML dosyasına yazılmaz. */
(function (WN) {
  'use strict';

  const DB_NAME = 'worknote';
  const STORE = 'workspaces';

  const request = (req) => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  function open() {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    return request(req);
  }

  async function withStore(mode, work) {
    const db = await open();
    try {
      return await request(work(db.transaction(STORE, mode).objectStore(STORE)));
    } finally {
      db.close();
    }
  }

  async function all() {
    const rows = await withStore('readonly', (store) => store.getAll());
    return rows.sort((a, b) => b.openedAt - a.openedAt);
  }

  /** Aynı klasör zaten listedeyse kaydını günceller. */
  async function remember(handle, name, logo) {
    let existing = null;
    for (const row of await all()) {
      if (await row.handle.isSameEntry(handle)) { existing = row; break; }
    }
    const row = { ...(existing ?? { id: crypto.randomUUID() }), handle, name, logo, openedAt: Date.now() };
    await withStore('readwrite', (store) => store.put(row));
    return row;
  }

  const update = (row) => withStore('readwrite', (store) => store.put(row));
  const forget = (id) => withStore('readwrite', (store) => store.delete(id));

  WN.recents = { all, remember, update, forget };
})(window.WN);
