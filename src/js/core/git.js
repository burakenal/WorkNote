/*
 * Projelerin git geçmişi ve push edilmemiş commit'leri. git çalıştırılmaz, hiçbir şey yazılmaz; yalnızca .git klasörü okunur.
 * Geçmiş HEAD günlüğünden (logs/HEAD) gelir. Bu günlük, klasörün bu bilgisayardaki kopyasında yapılanları tutar: pull ile gelen,
 * başkasına ait commit'ler içinde yoktur. git eski satırları zamanla siler (varsayılan 90 gün).
 */
(function (WN) {
  'use strict';

  // <önceki özet> <yeni özet> Ad <e-posta> <saniye> <saat dilimi> TAB <işlem>: <başlık>
  const LINE = /^([0-9a-f]{40,64}) ([0-9a-f]{40,64}) .*> (\d+) [+-]\d{4}\t(.*)$/;
  // Birleştirme, rebase ve pull yeni iş değildir; alınmaz.
  const COMMIT = /^(?:commit(?: \((initial|amend|cherry-pick)\))?|cherry-pick|revert): (.+)$/;

  /** Günlük dosyasındaki commit'ler, eskiden yeniye. --amend ilk commit'in yerine geçer, gününü değiştirmez. */
  function parseLog(text) {
    const commits = [];
    for (const line of text.split(/\r?\n/)) {
      const [, before, hash, seconds, message] = LINE.exec(line) ?? [];
      const [, kind, title] = COMMIT.exec(message ?? '') ?? [];
      if (!title) continue;
      const amended = kind === 'amend' && commits.find((commit) => commit.hash === before);
      if (amended) Object.assign(amended, { hash, title });
      else commits.push({ hash, title, at: Number(seconds) * 1000 });
    }
    return commits;
  }

  /** Yoksa null. ".git" bir dosyaysa (worktree, submodule) da null döner; worktree'ler ana depodan okunur. */
  async function gitDirectory(directory) {
    try {
      return await WN.files.optional(directory.getDirectoryHandle('.git'));
    } catch (error) {
      if (error.name === 'TypeMismatchError') return null;
      throw error;
    }
  }

  const DAY = 24 * 60 * 60 * 1000;
  const RECENT_DAYS = 30; // etkin olmayan dal, bu süredir commit almadıysa bırakılmış sayılır
  const WALK_LIMIT = 5000;

  /** Klasörün kendisindeki ve bir alt düzeyindeki depolar: [{ name, git }]. name, depo alt klasördeyse onun adıdır. */
  async function repositories(directory, ignored) {
    const children = (await WN.files.list(directory)).filter((entry) => entry.kind === 'directory' && !WN.files.isIgnored(entry.name, ignored));
    const found = await Promise.all([
      gitDirectory(directory).then((git) => ({ name: '', git })),
      ...children.map(async (child) => ({ name: child.name, git: await gitDirectory(child).catch(() => null) })),
    ]);
    return found.filter(({ git }) => git);
  }

  async function read(git, path) {
    const handle = await WN.files.optional(WN.files.fileAt(git, path));
    return handle ? WN.files.decodeText(new Uint8Array(await (await handle.getFile()).arrayBuffer())) ?? '' : '';
  }

  /** Depoda ve ona bağlı worktree'lerde yapılan commit'ler, eskiden yeniye. */
  async function commits(git) {
    const worktrees = await WN.files.optional(git.getDirectoryHandle('worktrees'));
    const names = worktrees ? (await WN.files.list(worktrees)).map((entry) => entry.name) : [];
    const texts = await Promise.all([['logs', 'HEAD'], ...names.map((name) => ['worktrees', name, 'logs', 'HEAD'])].map((path) => read(git, path)));
    return texts.flatMap(parseLog).sort((a, b) => a.at - b.at);
  }

  /** repositories() ile bulunan depoların commit'leri; repository, deponun adıdır. */
  async function allCommits(found) {
    return (await Promise.all(found.map(async ({ name, git }) => (await commits(git)).map((commit) => ({ ...commit, repository: name }))))).flat();
  }

  /** Etkin dalın adı; dal dışında bir commit açıksa kısa özeti. */
  async function branch(git) {
    const head = (await read(git, ['HEAD'])).trim();
    return /^ref: refs\/heads\/(.+)$/.exec(head)?.[1] ?? head.slice(0, 7);
  }

  // ---- Push edilmemiş commit'ler
  /** Dallar ve uzak dallar: "refs/heads/main" → özet. Tek dosyadaki kayıt, packed-refs'tekinden yenidir. */
  async function references(git) {
    const found = new Map();
    for (const [, hash, name] of (await read(git, ['packed-refs'])).matchAll(/^([0-9a-f]{40,64}) (refs\/(?:heads|remotes)\/.+)$/gm)) found.set(name, hash);
    async function visit(directory, path) {
      for (const entry of await WN.files.list(directory)) {
        if (entry.kind === 'directory') await visit(entry, [...path, entry.name]);
        else {
          const hash = (await read(directory, [entry.name])).trim();
          if (/^[0-9a-f]{40,64}$/.test(hash)) found.set([...path, entry.name].join('/'), hash); // origin/HEAD başka bir dalı gösterir, alınmaz
        }
      }
    }
    for (const kind of ['heads', 'remotes']) {
      const directory = await WN.files.optional(WN.files.directoryAt(git, ['refs', kind]));
      if (directory) await visit(directory, ['refs', kind]);
    }
    return found;
  }

  /** .git/config: uzak depo tanımlı mı ve hangi dal nereye gönderiliyor ("main" → "refs/remotes/origin/main"). */
  function parseConfig(text) {
    const branches = new Map();
    let remote = false;
    let current = null;
    for (const line of text.split(/\r?\n/)) {
      const [, section, name] = /^\s*\[(\w+)(?:\s+"(.*)")?\]/.exec(line) ?? [];
      if (section) {
        current = section.toLowerCase() === 'branch' && name ? {} : null;
        if (current) branches.set(name.replace(/\\(.)/g, '$1'), current);
        remote ||= section.toLowerCase() === 'remote' && !!name;
      }
      const [, key, value] = /^\s*(remote|merge)\s*=\s*"?([^"]*?)"?\s*$/i.exec(line) ?? [];
      if (current && key) current[key.toLowerCase()] = value;
    }
    const upstreams = new Map([...branches].filter(([, { remote: target, merge }]) => target && target !== '.' && merge)
      .map(([name, { remote: target, merge }]) => [name, `refs/remotes/${target}/${merge.replace('refs/heads/', '')}`]));
    return { remote, upstreams };
  }

  /**
   * Hiçbir uzak dalda olmayan commit'ler: { count, branches }, etkin dal başta. git'teki karşılığı: git log --branches --not --remotes.
   * Uzak depo tanımlı değilse null. Uzak dalların son bilinen hali esas alınır; sunucuya bağlanılmaz.
   * Sayılmayan dallar: sunucuda silinmiş olanlar (birleştirilmiştir) ve etkin olmayıp RECENT_DAYS gündür commit almayanlar.
   */
  async function unpushed(git, now = Date.now()) {
    const { remote, upstreams } = parseConfig(await read(git, ['config']));
    if (!remote) return null;
    const found = await references(git);
    const named = (prefix) => [...found].filter(([name]) => name.startsWith(prefix)).map(([name, hash]) => [name.slice(prefix.length), hash]);
    const pushed = new Set(named('refs/remotes/').map(([, hash]) => hash));
    const active = await branch(git);
    const objects = WN.gitObjects.open(git);

    const candidates = [];
    for (const [name, hash] of named('refs/heads/')) {
      const upstream = upstreams.get(name);
      if (pushed.has(hash)) continue;
      if (upstream && pushed.size && !found.has(upstream)) continue;
      // Sunucuda yeni commit varsa dal geride kalır; ucu daha önce gönderilmişse geçmişi gezmeye gerek yoktur.
      if (upstream && (await read(git, ['logs', ...upstream.split('/')])).includes(hash)) continue;
      if (name !== active && ((await objects.commit(hash))?.at ?? 0) < now - RECENT_DAYS * DAY) continue;
      candidates.push({ name, hash });
    }
    if (!candidates.length) return { count: 0, branches: [] };

    // Yeniden eskiye doğru gezilir. Uzak dallardan ulaşılan commit push edilmiştir; geride yalnızca onlar kalınca durulur.
    const nodes = new Map();
    const queue = new Set();
    async function reach(hash, isPushed) {
      let node = nodes.get(hash);
      if (!node) {
        if (nodes.size >= WALK_LIMIT) throw new Error('Geçmiş çok uzun; push durumu hesaplanmadı');
        const commit = await objects.commit(hash);
        node = { at: commit?.at ?? 0, parents: commit?.parents ?? [], pushed: isPushed || !commit }; // bu kopyada olmayan commit sunucudadır
        nodes.set(hash, node);
        queue.add(node);
      } else if (isPushed && !node.pushed) {
        node.pushed = true;
        queue.add(node);
      }
    }
    const open = () => [...nodes.values()].filter((node) => !node.pushed);
    const newest = () => [...queue].reduce((a, b) => (b.at > a.at ? b : a));
    for (const hash of pushed) await reach(hash, true);
    for (const { hash } of candidates) await reach(hash, false);
    while (queue.size) {
      const node = newest();
      // Bilgisayarların saati biraz kayabilir; bir günlük pay bırakılır.
      if (node.at < Math.min(...open().map(({ at }) => at)) - DAY) break;
      queue.delete(node);
      for (const parent of node.parents) await reach(parent, node.pushed);
    }
    const branches = candidates.filter(({ hash }) => !nodes.get(hash).pushed).map(({ name }) => name);
    return { count: open().length, branches: branches.sort((a, b) => (b === active) - (a === active) || a.localeCompare(b, WN.locale)) };
  }

  WN.git = { parseLog, repositories, commits, allCommits, branch, unpushed };
})(window.WN);
