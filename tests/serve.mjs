// dist/WorkNote.html'i uygulama içi tarayıcı panelinde açmak için yerel sunucu (.claude/launch.json). Tarayıcı başlatmaz.
// Panelde klasör seçici yoktur; yalnızca o durumda, seçici tarayıcının özel dosya sistemindeki (OPFS) örnek klasöre yönlendirilir.
// Kaynak klasörü seçilirken iki örnek deposu olan "Örnek Kaynak" klasörü verilir; commit'leri son birkaç güne dağılır.
// portal-api'nin son iki commit'i push edilmemiştir.
// Yeni sürüm uyarısı için WorkNote klasörü seçilirken, GitHub'da bekleyen dört değişikliği olan örnek bir "WorkNote" deposu verilir.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const artifact = new URL('../dist/WorkNote.html', import.meta.url);
const port = Number(process.env.PORT ?? 4178);

const SAMPLE = `<script>
if (!window.showDirectoryPicker) window.showDirectoryPicker = async ({ id } = {}) => {
  const storage = await navigator.storage.getDirectory();
  if (id === 'worknote-source') {
    const source = await storage.getDirectoryHandle('Örnek Kaynak', { create: true });
    const commits = { 'portal-api': ['Oturum süresi ayarlanabilir oldu', 'Rapor sorgusu hızlandırıldı', 'Yetki hatası düzeltildi', 'Birim testleri eklendi', 'Günlük kaydı sadeleştirildi', 'Eski uç kaldırıldı', 'Sürüm 2.4'], 'portal-ui': ['Giriş ekranı yenilendi', 'Tablo sıralaması düzeltildi'] };
    for (const [name, titles] of Object.entries(commits)) {
      const git = await (await source.getDirectoryHandle(name, { create: true })).getDirectoryHandle('.git', { create: true });
      const write = async (dir, file, text) => { const stream = await (await dir.getFileHandle(file, { create: true })).createWritable(); await stream.write(text); await stream.close(); };
      const at = (dir, parts) => parts.reduce(async (parent, part) => (await parent).getDirectoryHandle(part, { create: true }), dir);
      const current = name === 'portal-ui' ? 'main' : 'ozellik/rapor';
      const hash = (index) => String(index + 1).padStart(40, name === 'portal-ui' ? 'b' : 'a');
      const seconds = (index) => Math.floor(Date.now() / 1000) - (titles.length - index) * 900 - (index < 2 ? 86400 : 0);
      await write(git, 'HEAD', 'ref: refs/heads/' + current + '\\n');
      await write(git, 'config', '[remote "origin"]\\n\\turl = https://git.ornek.com/' + name + '.git\\n[branch "' + current + '"]\\n\\tremote = origin\\n\\tmerge = refs/heads/' + current + '\\n');
      const refs = { heads: titles.length - 1, 'remotes/origin': titles.length - (name === 'portal-ui' ? 1 : 3) };
      for (const [path, index] of Object.entries(refs)) await write(await at(git, ['refs', ...path.split('/'), ...current.split('/').slice(0, -1)]), current.split('/').at(-1), hash(index) + '\\n');
      for (const index of titles.keys()) {
        const body = 'tree ' + '0'.repeat(40) + '\\n' + (index ? 'parent ' + hash(index - 1) + '\\n' : '') + 'author Ö <o@ornek.com> ' + seconds(index) + ' +0300\\ncommitter Ö <o@ornek.com> ' + seconds(index) + ' +0300\\n\\n' + titles[index] + '\\n';
        const packed = new Blob(['commit ' + new Blob([body]).size + '\\0' + body]).stream().pipeThrough(new CompressionStream('deflate'));
        await write(await at(git, ['objects', hash(index).slice(0, 2)]), hash(index).slice(2), await new Response(packed).blob());
      }
      await write(await git.getDirectoryHandle('logs', { create: true }), 'HEAD', titles.map((title, index) => hash(index - 1) + ' ' + hash(index) + ' Örnek Kişi <ornek@ornek.com> ' + seconds(index) + ' +0300\\tcommit: ' + title + '\\n').join(''));
    }
    return source;
  }
  if (id === 'worknote-home') {
    const home = await storage.getDirectoryHandle('WorkNote', { create: true });
    const put = async (path, data) => {
      const parts = path.split('/');
      const dir = await parts.slice(0, -1).reduce(async (parent, part) => (await parent).getDirectoryHandle(part, { create: true }), home);
      const stream = await (await dir.getFileHandle(parts.at(-1), { create: true })).createWritable();
      await stream.write(data);
      await stream.close();
    };
    const object = async (hash, type, ...parts) => {
      const body = new Blob(parts);
      await put('.git/objects/' + hash.slice(0, 2) + '/' + hash.slice(2), await new Response(new Blob([type + ' ' + body.size + '\\0', body]).stream().pipeThrough(new CompressionStream('deflate'))).blob());
    };
    const bytes = (hash) => Uint8Array.from(hash.match(/../g), (pair) => parseInt(pair, 16));
    const hash = (mark, index) => (mark + index).repeat(20);
    const titles = ['Sürüm 1', 'Menüde arama hızlandı', 'Yeni sürüm gelince sayfada uyarı çıkar', 'Haftalık rapor yapıştırılınca biçimini korur', 'Koyu temada tablo çizgileri düzeltildi'];
    for (const [index, title] of titles.entries()) {
      await object(hash('d', index), 'tree', '100644 WorkNote.html\\0', bytes(hash('e', index)));
      await object(hash('c', index), 'tree', '40000 dist\\0', bytes(hash('d', index)));
      const at = Math.floor(Date.now() / 1000) - (titles.length - index) * 3600;
      await object(hash('a', index), 'commit', 'tree ' + hash('c', index) + '\\n' + (index ? 'parent ' + hash('a', index - 1) + '\\n' : '') + 'author Ö <o@ornek.com> ' + at + ' +0300\\ncommitter Ö <o@ornek.com> ' + at + ' +0300\\n\\n' + title + '\\n');
    }
    await put('.git/HEAD', 'ref: refs/heads/main\\n');
    await put('.git/config', '[remote "origin"]\\n\\turl = https://git.ornek.com/WorkNote.git\\n[branch "main"]\\n\\tremote = origin\\n\\tmerge = refs/heads/main\\n');
    await put('.git/refs/heads/main', hash('a', 0) + '\\n');
    await put('.git/refs/remotes/origin/main', hash('a', titles.length - 1) + '\\n');
    await put('.git/FETCH_HEAD', hash('a', titles.length - 1) + '\\n');
    await put('dist/WorkNote.html', document.querySelector('meta[name="worknote-build"]').outerHTML);
    return home;
  }
  const root = await storage.getDirectoryHandle('Örnek Projeler', { create: true });
  const files = { 'Alfa Portal': ['okuma.txt', 'Sunucu: app01'], 'Işık Entegrasyon': ['plan.md', '# Plan'], Zeta: ['a.txt', 'a'] };
  for (const [project, [name, text]] of Object.entries(files)) {
    const dir = await root.getDirectoryHandle(project, { create: true });
    const stream = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await stream.write(text);
    await stream.close();
  }
  return root;
};
</script>`;

createServer((request, response) => {
  const home = new URL(request.url, 'http://localhost').pathname === '/';
  response.writeHead(home ? 200 : 204, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  response.end(home ? readFileSync(artifact, 'utf8').replace(/<head>/i, (tag) => tag + SAMPLE) : undefined);
}).listen(port, '127.0.0.1', () => console.log(`WorkNote: http://localhost:${port}`));
