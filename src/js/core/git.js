/*
 * Projelerin git geçmişi. git çalıştırılmaz, hiçbir şey yazılmaz; yalnızca .git içindeki HEAD günlüğü (logs/HEAD) okunur.
 * Bu günlük, klasörün bu bilgisayardaki kopyasında yapılanları tutar: pull ile gelen, başkasına ait commit'ler içinde yoktur.
 * git eski satırları zamanla siler (varsayılan 90 gün).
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

  WN.git = { parseLog, repositories, commits, allCommits, branch };
})(window.WN);
