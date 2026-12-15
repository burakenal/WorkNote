// dist/WorkNote.html'i uygulama içi tarayıcı panelinde açmak için yerel sunucu (.claude/launch.json). Tarayıcı başlatmaz.
// Panelde klasör seçici yoktur; yalnızca o durumda, seçici tarayıcının özel dosya sistemindeki (OPFS) örnek klasöre yönlendirilir.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const artifact = new URL('../dist/WorkNote.html', import.meta.url);
const port = Number(process.env.PORT ?? 4178);

const SAMPLE = `<script>
if (!window.showDirectoryPicker) window.showDirectoryPicker = async () => {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Örnek Projeler', { create: true });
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
