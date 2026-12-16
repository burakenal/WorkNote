// dist/WorkNote.html'i uygulama içi tarayıcı panelinde açmak için yerel sunucu (.claude/launch.json). Tarayıcı başlatmaz.
// Panelde klasör seçici yoktur; yalnızca o durumda, seçici tarayıcının özel dosya sistemindeki (OPFS) örnek klasöre yönlendirilir.
// Kaynak klasörü seçilirken iki örnek deposu olan "Örnek Kaynak" klasörü verilir; commit'leri son birkaç güne dağılır.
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
      const hash = (index) => String(index + 1).padStart(40, name === 'portal-ui' ? 'b' : 'a');
      const seconds = (index) => Math.floor(Date.now() / 1000) - (titles.length - index) * 900 - (index < 2 ? 86400 : 0);
      await write(git, 'HEAD', 'ref: refs/heads/' + (name === 'portal-ui' ? 'main' : 'ozellik/rapor') + '\\n');
      await write(await git.getDirectoryHandle('logs', { create: true }), 'HEAD', titles.map((title, index) => hash(index - 1) + ' ' + hash(index) + ' Örnek Kişi <ornek@ornek.com> ' + seconds(index) + ' +0300\\tcommit: ' + title + '\\n').join(''));
    }
    return source;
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
