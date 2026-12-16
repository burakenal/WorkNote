/*
 * Git'in nesne deposundan commit okur: tek dosya halindeki nesneler (objects/ab/…) ve paketler (objects/pack).
 * git çalıştırılmaz, hiçbir şey yazılmaz. Dosya içerikleri okunmaz; yalnızca commit'ler ve klasör listeleri (tree) okunur.
 */
(function (WN) {
  'use strict';

  const INDEX_HEAD = 8 + 256 * 4; // imza, sürüm ve özetin ilk baytına göre sayaçlar
  const OFS_DELTA = 6;
  const REF_DELTA = 7;
  const STEP = 512;

  const known = new Map(); // özet → commit; özet içerikten geldiği için okunan commit hiç değişmez, her depoda aynıdır

  const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
  const toBytes = (hash) => Uint8Array.from(hash.match(/../g), (pair) => parseInt(pair, 16));
  const toHash = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

  /** Paketin içinde nesnenin nerede bittiği yazmaz, yalnızca açılmış boyu bellidir: o boya ulaşana kadar parça parça okunur. */
  async function inflate(blob, size) {
    const { readable, writable } = new DecompressionStream('deflate');
    const reader = readable.getReader();
    const writer = writable.getWriter();
    const result = new Uint8Array(size);
    let filled = 0;
    (async () => {
      for (let at = 0; filled < size && at < blob.size; at += STEP) await writer.write(await bytesOf(blob.slice(at, at + STEP)));
      await writer.close();
    })().catch(() => {}); // son parçada sıradaki nesnenin baytları da vardır; akış bunu hata sayar
    while (filled < size) {
      const { value, done } = await reader.read();
      if (done) throw new Error('Git nesnesi eksik');
      result.set(value.subarray(0, size - filled), filled);
      filled += value.length;
    }
    reader.cancel().catch(() => {});
    return result;
  }

  /** Paketteki fark kaydını temel nesneye uygular: ya temelden kopyala ya da yeni bayt ekle. */
  function applyDelta(base, delta) {
    let at = 0;
    const size = () => {
      let value = 0;
      for (let scale = 1; ; scale *= 128) {
        const byte = delta[at++];
        value += (byte & 127) * scale;
        if (byte < 128) return value;
      }
    };
    size(); // temelin boyu
    const result = new Uint8Array(size());
    let filled = 0;
    while (at < delta.length) {
      const code = delta[at++];
      let part;
      if (code & 128) {
        let from = 0;
        let length = 0;
        for (let i = 0; i < 4; i += 1) if (code & (1 << i)) from += delta[at++] * 256 ** i;
        for (let i = 0; i < 3; i += 1) if (code & (16 << i)) length += delta[at++] * 256 ** i;
        part = base.subarray(from, from + (length || 0x10000));
      } else {
        part = delta.subarray(at, at + code);
        at += code;
      }
      result.set(part, filled);
      filled += part.length;
    }
    return result;
  }

  async function openPack(directory, name) {
    const [index, pack] = await Promise.all(['.idx', '.pack'].map(async (extension) => (await directory.getFileHandle(name + extension)).getFile()));
    const head = new DataView((await bytesOf(index.slice(0, INDEX_HEAD))).buffer);
    if (head.getUint32(0) !== 0xff744f63 || head.getUint32(4) !== 2) throw new Error(`Paket dizini tanınmıyor: ${name}`);
    const before = (byte) => (byte < 0 ? 0 : head.getUint32(8 + byte * 4));
    const total = before(255);

    /** Nesnenin paketteki yeri; pakette yoksa null. */
    async function offsetOf(hash) {
      const wanted = toBytes(hash);
      const width = wanted.length;
      const first = before(wanted[0] - 1);
      const names = await bytesOf(index.slice(INDEX_HEAD + first * width, INDEX_HEAD + before(wanted[0]) * width));
      let row = 0;
      while (row * width < names.length && !wanted.every((byte, i) => names[row * width + i] === byte)) row += 1;
      if (row * width >= names.length) return null;
      const number = async (at, length) => new DataView((await bytesOf(index.slice(at, at + length))).buffer);
      const offsets = INDEX_HEAD + total * (width + 4); // özetler ve denetim toplamlarından sonra
      const offset = (await number(offsets + (first + row) * 4, 4)).getUint32(0);
      if (offset < 0x80000000) return offset;
      return Number((await number(offsets + total * 4 + (offset - 0x80000000) * 8, 8)).getBigUint64(0)); // 2 GB'den büyük paket
    }

    async function read(offset, width) {
      const start = await bytesOf(pack.slice(offset, offset + 64));
      let at = 0;
      let byte = start[at++];
      const type = (byte >> 4) & 7;
      let size = byte & 15;
      for (let scale = 16; byte & 128; scale *= 128) {
        byte = start[at++];
        size += (byte & 127) * scale;
      }
      let base = null;
      if (type === OFS_DELTA) {
        byte = start[at++];
        let distance = byte & 127;
        while (byte & 128) {
          byte = start[at++];
          distance = (distance + 1) * 128 + (byte & 127);
        }
        base = await read(offset - distance, width);
      } else if (type === REF_DELTA) {
        base = await read(await offsetOf(toHash(start.subarray(at, at + width))), width);
        at += width;
      }
      const data = await inflate(pack.slice(offset + at), size);
      return base ? applyDelta(base, data) : data;
    }

    return async (hash) => {
      const offset = await offsetOf(hash);
      return offset === null ? null : read(offset, hash.length / 2);
    };
  }

  /** Klasör listesindeki satırın özeti; yoksa null. Satırlar: "<izin> <ad>\0" ve ardından özetin baytları. */
  function treeEntry(bytes, name, width) {
    for (let at = 0; at < bytes.length;) {
      const end = bytes.indexOf(0, at);
      const row = new TextDecoder().decode(bytes.subarray(at, end));
      at = end + 1 + width;
      if (row.slice(row.indexOf(' ') + 1) === name) return toHash(bytes.subarray(end + 1, at));
    }
    return null;
  }

  /**
   * commit(özet) → { at, parents, title, tree }; nesne bu kopyada yoksa (ör. sığ klon) null.
   * fileHash(özet, yol) → dosyanın o commit'teki özeti; içerik aynıysa özet de aynıdır. Dosya yoksa null.
   */
  function open(git) {
    const { optional } = WN.files;
    let packs = null;

    async function openPacks() {
      const directory = await optional(WN.files.directoryAt(git, ['objects', 'pack']));
      const names = directory ? (await WN.files.list(directory)).map((entry) => entry.name).filter((name) => name.endsWith('.idx')) : [];
      return Promise.all(names.map((name) => openPack(directory, name.slice(0, -4))));
    }

    async function read(hash) {
      const single = await optional(WN.files.fileAt(git, ['objects', hash.slice(0, 2), hash.slice(2)]));
      if (single) {
        const stream = (await single.getFile()).stream().pipeThrough(new DecompressionStream('deflate'));
        const bytes = await bytesOf(new Response(stream));
        return bytes.subarray(bytes.indexOf(0) + 1); // "commit 234\0"
      }
      packs ??= openPacks();
      for (const find of await packs) {
        const bytes = await find(hash);
        if (bytes) return bytes;
      }
      return null;
    }

    async function commit(hash) {
      if (known.has(hash)) return known.get(hash);
      const bytes = await read(hash);
      if (!bytes) return null;
      const text = new TextDecoder().decode(bytes);
      const [head] = text.split('\n\n', 1);
      const result = {
        at: Number(/^committer .*> (\d+)/m.exec(head)?.[1] ?? 0) * 1000,
        parents: [...head.matchAll(/^parent ([0-9a-f]+)$/gm)].map(([, parent]) => parent),
        title: text.slice(head.length).trimStart().split('\n', 1)[0],
        tree: /^tree ([0-9a-f]+)$/m.exec(head)?.[1],
      };
      known.set(hash, result);
      return result;
    }

    async function fileHash(hash, path) {
      let current = (await commit(hash))?.tree;
      for (const name of path) {
        const bytes = current && await read(current);
        current = bytes ? treeEntry(bytes, name, hash.length / 2) : null;
      }
      return current ?? null;
    }

    return { commit, fileHash };
  }

  WN.gitObjects = { open };
})(window.WN);
