/* File System Access API üzerinde ince bir katman: izin, gezinme, okuma, yazma, metin çözme. */
(function (WN) {
  'use strict';

  const TEXT_EXTENSIONS = new Set((
    'txt md markdown log csv tsv json xml yml yaml ini conf config cfg env sql cs vb js mjs ts tsx jsx css scss less ' +
    'html htm cshtml razor aspx ascx csproj sln props targets ps1 psm1 bat cmd sh py java kt go rs php rb c h cpp hpp ' +
    'properties toml rdp reg gitignore editorconfig dockerfile svg'
  ).split(' '));
  const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif']);
  const MAX_DEPTH = 16;

  const supported = () => typeof window.showDirectoryPicker === 'function' && !!window.crypto?.subtle;

  /** Klasör seçtirir; kullanıcı vazgeçerse null döner. */
  async function pickDirectory(options = { id: 'worknote', mode: 'readwrite' }) {
    try {
      return await window.showDirectoryPicker(options);
    } catch (error) {
      if (error.name === 'AbortError') return null;
      throw error;
    }
  }

  async function hasPermission(handle, mode = 'readwrite') {
    return (await handle.queryPermission({ mode })) === 'granted';
  }

  /** Kullanıcı tıklaması içinden çağrılmalıdır; tarayıcı izin penceresini ancak o zaman açar. */
  async function ensurePermission(handle, mode = 'readwrite') {
    return (await hasPermission(handle, mode)) || (await handle.requestPermission({ mode })) === 'granted';
  }

  /** Alt öğe yoksa null döner, diğer hataları yükseltir. */
  async function optional(promise) {
    try {
      return await promise;
    } catch (error) {
      if (error.name === 'NotFoundError') return null;
      throw error;
    }
  }

  async function list(directory) {
    const entries = [];
    for await (const entry of directory.values()) entries.push(entry);
    return entries.sort((a, b) =>
      (a.kind === b.kind ? 0 : a.kind === 'directory' ? -1 : 1) ||
      a.name.localeCompare(b.name, WN.locale, { numeric: true, sensitivity: 'base' }));
  }

  async function directoryAt(root, parts) {
    let current = root;
    for (const part of parts) current = await current.getDirectoryHandle(part);
    return current;
  }

  async function fileAt(root, parts) {
    const directory = await directoryAt(root, parts.slice(0, -1));
    return directory.getFileHandle(parts.at(-1));
  }

  async function write(directory, name, data) {
    const handle = await directory.getFileHandle(name, { create: true });
    const stream = await handle.createWritable();
    try {
      await stream.write(data);
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
    await stream.close();
    return handle.getFile();
  }

  function isIgnored(name, ignored) {
    return name.startsWith('.') || name.startsWith('$') || ignored.has(name.toLowerCase());
  }

  /**
   * Klasörü özyinelemeli gezer ve göreli dosya yollarını döndürür.
   * Okunamayan alt klasörler atlanır; sonuç limit'e ulaşırsa truncated true olur.
   */
  async function walk(directory, { ignored, limit, signal }) {
    const paths = [];
    let truncated = false;
    async function visit(current, prefix, depth) {
      let entries;
      try {
        entries = await list(current);
      } catch {
        return;
      }
      for (const entry of entries) {
        if (signal?.aborted) throw new DOMException('İptal edildi', 'AbortError');
        if (paths.length >= limit) { truncated = true; return; }
        if (entry.kind === 'file') paths.push(prefix + entry.name);
        else if (isIgnored(entry.name, ignored)) continue;
        else if (depth >= MAX_DEPTH) truncated = true;
        else await visit(entry, `${prefix}${entry.name}/`, depth + 1);
      }
    }
    await visit(directory, '', 0);
    return { paths, truncated };
  }

  /** Metni çözer: BOM, sonra UTF-8, olmazsa eski Windows Türkçe (1254). İkili dosyada null döner. */
  function decodeText(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    if (bytes.subarray(0, 8192).includes(0)) return null;
    try {
      // stream: kırpılmış dosyada sondaki yarım karakter hata sayılmasın
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true });
    } catch {
      return new TextDecoder('windows-1254').decode(bytes);
    }
  }

  function previewKind(name) {
    const ext = WN.extension(name);
    if (IMAGE_EXTENSIONS.has(ext)) return 'image';
    if (ext === 'pdf') return 'pdf';
    if (TEXT_EXTENSIONS.has(ext)) return 'text';
    return 'unknown';
  }

  WN.files = {
    supported, pickDirectory, hasPermission, ensurePermission, optional, list, directoryAt, fileAt,
    write, walk, isIgnored, decodeText, previewKind,
  };
})(window.WN);
