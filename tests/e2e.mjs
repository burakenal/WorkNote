// Uçtan uca test. Klasör seçici, tarayıcının özel dosya sistemindeki (OPFS) örnek klasöre yönlendirilir;
// bu tanıtıcılar gerçek klasörlerle aynı arayüzü kullanır. Gerçek klasör seçme ve izin penceresi otomatik denenemez.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from './browser.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const artifact = join(root, 'dist/WorkNote.html');
const shots = process.env.WORKNOTE_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const MASTER = 'doğru-at-pil-zımba';
const NEXT_MASTER = 'yeni-parola-2026';
const SECRET = { username: 'svc_portal_gizli', password: 'P@rola-Çok-Gizli-42', extra: 'Server=db01;Uid=gizli_ek' };
const PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>';

// Sayfanın içine enjekte edilen yardımcılar
const HELPERS = `
  window.T = {
    root: async (name) => (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true }),
    async put(name, path, data) {
      let dir = await T.root(name);
      const parts = path.split('/');
      for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
      const stream = await (await dir.getFileHandle(parts.at(-1), { create: true })).createWritable();
      await stream.write(Array.isArray(data) ? new Uint8Array(data) : data);
      await stream.close();
    },
    async dir(name, ...parts) { let dir = await T.root(name); for (const part of parts) dir = await dir.getDirectoryHandle(part); return dir; },
    async names(name, ...parts) { const list = []; for await (const key of (await T.dir(name, ...parts)).keys()) list.push(key); return list.sort(); },
    async base64(name, path) {
      const parts = path.split('/');
      const file = await (await (await T.dir(name, ...parts.slice(0, -1))).getFileHandle(parts.at(-1))).getFile();
      let text = ''; for (const byte of new Uint8Array(await file.arrayBuffer())) text += String.fromCharCode(byte);
      return btoa(text);
    },
    visible: (node) => node.getClientRects().length > 0,
    scope: () => [...document.querySelectorAll('dialog[open]')].at(-1) ?? document,
    button(label, scope = T.scope()) {
      return [...scope.querySelectorAll('button, [role=tab]')].find((node) => T.visible(node) && (node.textContent.trim() === label || node.getAttribute('aria-label') === label || node.textContent.trim().startsWith(label + '\\u0000')));
    },
    click(label) { const node = T.button(label); if (!node) throw new Error('Düğme yok: ' + label); node.click(); },
    project(name) { const node = [...document.querySelectorAll('.project')].find((item) => item.querySelector('.project-name').textContent === name); if (!node) throw new Error('Proje yok: ' + name); node.click(); },
    field(label) {
      const node = [...T.scope().querySelectorAll('label')].find((item) => item.textContent === label);
      if (!node) throw new Error('Alan yok: ' + label);
      return document.getElementById(node.htmlFor);
    },
    set(node, value) { node.value = value; node.dispatchEvent(new Event('input', { bubbles: true })); },
    fill(label, value) { T.set(T.field(label), value); },
    text: (selector) => document.querySelector(selector)?.textContent ?? '',
    saved: () => document.querySelector('.save-state')?.dataset.kind === 'saved',
  };
  window.showDirectoryPicker = () => T.root(window.pickName ?? 'Projeler');
  // Başsız tarayıcıda pano odak ister; kopyalanan değeri yakala.
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.copied = text; } } });
`;

const server = createServer((request, response) => {
  response.writeHead(request.url === '/' ? 200 : 204, { 'content-type': 'text/html; charset=utf-8' });
  response.end(request.url === '/' ? readFileSync(artifact) : undefined);
});
await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await launch();

let failed = 0;
async function test(name, work) {
  try {
    await work();
    console.log(`  ok    ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`  HATA  ${name}\n        ${String(error.message).replace(/\n/g, '\n        ')}`);
  }
}

let page;
const js = (expression) => page.evaluate(expression);
const until = (expression, label) => page.waitFor(expression, label);
const shot = async (name) => { if (shots) await page.screenshot(join(shots, `${name}.png`)); };
const str = JSON.stringify;

const scratch = mkdtempSync(join(tmpdir(), 'worknote-test-'));
const opened = [];

async function readDatabase(workspace = 'Projeler') {
  const bytes = Buffer.from(await js(`T.base64(${str(workspace)}, '.worknote/worknote.db')`), 'base64');
  const path = join(scratch, `${opened.length}.db`);
  writeFileSync(path, bytes);
  const db = new DatabaseSync(path, { readOnly: true });
  opened.push(db);
  return { bytes, db };
}

async function openProject(name) {
  await js(`T.project(${str(name)})`);
  await until(`T.text('.project-head h1') === ${str(name)}`);
}

async function search(query) {
  await js(`T.set(document.getElementById('global-search'), ${str(query)})`);
  await new Promise((resolve) => { setTimeout(resolve, 300); }); // arama kutusu 150 ms bekler
  return js("T.text('.search-panel')");
}

async function unlock(password) {
  await js(`T.set(document.querySelector('.unlock-bar input'), ${str(password)}); T.click('Kasayı aç')`);
}

try {
  page = await browser.newPage(url, HELPERS);
  console.log('Kurulum');

  await test('ilk açılışta klasör seçtirir', async () => {
    await js(`(async () => {
      await T.put('Projeler', 'Alfa Portal/okuma.txt', 'Sunucu: app01\\nBağlantı ŞİFRESİ başka yerde');
      await T.put('Projeler', 'Alfa Portal/eski.txt', [0xfe, 0x69, 0x66, 0x72, 0x65, 0x20, 0xfd, 0xfe, 0xfd, 0x6b]);
      await T.put('Projeler', 'Alfa Portal/belgeler/Şartname.pdf', ${str(PDF)});
      await T.put('Projeler', 'Alfa Portal/belgeler/veri.xlsx', [0x50, 0x4b, 3, 4, 0, 0, 0, 0]);
      await T.put('Projeler', 'Alfa Portal/node_modules/gizli.js', 'x');
      await T.put('Projeler', 'Işık Entegrasyon/plan.md', '# Plan');
      await T.put('Projeler', 'Zeta/a.txt', 'a');
      await T.put('Projeler', 'kok.txt', 'kök dosyası');
    })()`);
    await until("!!T.button('Klasör seç')");
    await shot('01-acilis');
    await js("T.click('Klasör seç')");
    await until("T.text('h1') === 'Yeni çalışma alanı'");
    assert.match(await js("T.text('.start-card > p')"), /3 klasör bulundu/);
  });

  await test('kısa ya da uyuşmayan ana parolayı reddeder', async () => {
    await js("T.fill('Ana parola', 'kisa'); T.fill('Ana parola (tekrar)', 'kisa'); T.click('Çalışma alanını oluştur')");
    assert.match(await js("T.text('.form-error')"), /en az 10/);
    await js(`T.fill('Ana parola', ${str(MASTER)}); T.fill('Ana parola (tekrar)', 'baska-bir-parola'); T.click('Çalışma alanını oluştur')`);
    assert.match(await js("T.text('.form-error')"), /aynı değil/);
    await shot('02-kurulum');
  });

  await test('çalışma alanını kurar ve klasörleri proje yapar', async () => {
    await js(`T.fill('Klasörün tam yolu (isteğe bağlı)', 'D:\\\\Is\\\\Projeler\\\\'); T.fill('Ana parola (tekrar)', ${str(MASTER)}); T.click('Çalışma alanını oluştur')`);
    await until("document.querySelectorAll('.project').length === 4");
    assert.deepEqual(await js("[...document.querySelectorAll('.project-name')].map((n) => n.textContent)"), ['Genel', 'Alfa Portal', 'Işık Entegrasyon', 'Zeta']);
    const { db } = await readDatabase();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM projects').get().n, 4);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  });

  await test('ilk açılışta özet gelir; boş çalışma alanında da anlamlıdır', async () => {
    assert.equal(await js("T.text('.home h1')"), 'Özet');
    assert.equal(await js("document.querySelector('.nav-item[aria-current]').textContent"), 'Özet');
    assert.deepEqual(await js("[...document.querySelectorAll('.stat-value')].slice(0, 3).map((n) => n.textContent)"), ['3', '0', '0']);
    assert.match(await js("T.text('.chart .card-empty')"), /Son 12 haftada/);
    assert.equal(await js("document.querySelectorAll('.alerts li').length"), 0);
  });

  await test('üstte uygulama adı ve çalışma alanı adı görünür', async () => {
    assert.deepEqual(await js("['.brand span', '.workspace-name'].map((s) => [T.text(s), T.visible(document.querySelector(s))])"), [['WorkNote', true], ['Projeler', true]]);
  });

  await test('ana ekran pencereyi tam doldurur, sayfa taşmaz', async () => {
    assert.deepEqual(await js("[Math.round(document.querySelector('.main').getBoundingClientRect().bottom) - innerHeight, document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]"), [0, 0, 0]);
  });

  console.log('Notlar');
  await test('not ekler ve diske yazar', async () => {
    await openProject('Alfa Portal');
    await js("T.click('İlk notu yaz')");
    await js(`T.set(document.querySelector('.note-title-input'), 'Toplantı <img src=x onerror="window.xss=1">'); T.set(document.querySelector('.note-body'), 'Canlıya ÇIKIŞ tarihi 12 Ocak\\nSorumlu: ekip'); T.click('Kaydet')`);
    await until("T.saved() && document.querySelectorAll('.note-item').length === 1");
    const { db } = await readDatabase();
    const note = db.prepare('SELECT n.*, p.name AS project FROM notes n JOIN projects p ON p.id = n.project_id').get();
    assert.equal(note.project, 'Alfa Portal');
    assert.equal(note.body, 'Canlıya ÇIKIŞ tarihi 12 Ocak\nSorumlu: ekip');
  });

  await test('not başlığındaki HTML çalışmaz', async () => {
    assert.equal(await js('window.xss'), undefined);
    assert.equal(await js("document.querySelectorAll('.note-item img').length"), 0);
  });

  await test('kaydedilmemiş notta proje değiştirirken sorar, kaydederek geçer', async () => {
    await js("T.set(document.querySelector('.note-body'), 'ikinci sürüm'); T.project('Zeta')");
    await until("!!T.button('Kaydet ve devam et')");
    assert.equal(await js("T.text('.project-head h1')"), 'Alfa Portal');
    await js("T.click('Kaydet ve devam et')");
    await until("T.text('.project-head h1') === 'Zeta' && T.saved()");
    const { db } = await readDatabase();
    assert.equal(db.prepare('SELECT body FROM notes').get().body, 'ikinci sürüm');
  });

  await test('sekmedeki sayı ve düzenlenme bilgisi kayıtla birlikte güncellenir', async () => {
    await openProject('Alfa Portal');
    const count = () => js("document.getElementById('tab-notes').dataset.count ?? ''");
    assert.equal(await count(), '1');
    await js("T.click('Yeni not'); T.set(document.querySelector('.note-title-input'), 'Geçici')");
    assert.match(await js("T.text('.note-meta')"), /Kaydedilmemiş/);
    await js("T.click('Kaydet')");
    await until("T.saved() && document.querySelectorAll('.note-item').length === 2");
    assert.equal(await count(), '2');
    assert.match(await js("T.text('.note-meta')"), /Son düzenleme: Bugün/);
    await js("T.click('Notu sil')");
    assert.equal(await js('document.activeElement.textContent'), 'Vazgeç', 'silme onayında odak güvenli düğmede olmalı');
    await js("T.scope().querySelector('[type=submit]').click()");
    await until("T.saved() && document.querySelectorAll('.note-item').length === 1");
    assert.equal(await count(), '1');
  });

  console.log('Şifreler');
  await test('şifre kaydeder; dosyada düz metin yoktur', async () => {
    await openProject('Alfa Portal');
    await js("T.click('Şifreler')");
    await until("!!T.button('Yeni kayıt')");
    await js("T.click('Yeni kayıt')");
    await js(`T.fill('Başlık', 'Portal yönetimi'); T.fill('Adres veya sunucu', 'https://portal.ornek.test/yonetim'); T.fill('Kullanıcı adı', ${str(SECRET.username)}); T.fill('Şifre', ${str(SECRET.password)}); T.fill('Ek bilgi', ${str(SECRET.extra)}); T.click('Kaydet')`);
    await until("document.querySelectorAll('.secret').length === 1 && T.saved()");
    const { bytes, db } = await readDatabase();
    assert.equal(db.prepare('SELECT title FROM secrets').get().title, 'Portal yönetimi');
    for (const value of [...Object.values(SECRET), MASTER]) assert.equal(bytes.includes(Buffer.from(value)), false, `düz metin bulundu: ${value}`);
  });

  await test('şifre varsayılan gizli; göster ve kopyala çalışır', async () => {
    assert.equal(await js(`document.body.innerText.includes(${str(SECRET.password)})`), false);
    await js("T.click('Şifreyi göster')");
    await until(`document.body.innerText.includes(${str(SECRET.password)})`);
    await js("T.click('Şifreyi kopyala')");
    await until(`window.copied === ${str(SECRET.password)}`);
    await js("T.click('Ek bilgiyi göster')");
    await until(`T.text('.secret-extra') === ${str(SECRET.extra)}`);
    await shot('03-sifreler');
  });

  await test('kilitlenince çözülmüş değer ekrandan kalkar', async () => {
    await js("T.click('Kasa açık')");
    await until("!!document.querySelector('.unlock-bar')");
    const html = await js('document.body.innerHTML');
    for (const value of Object.values(SECRET)) assert.equal(html.includes(value), false);
    await shot('04-kilitli');
  });

  await test('yanlış ana parola açmaz, doğrusu açar', async () => {
    await unlock('yanlis-parola-123');
    await until("/yanlış/.test(T.text('.unlock-bar .form-error'))");
    await until("!T.button('Kasayı aç').disabled");
    await unlock(MASTER);
    await until(`document.body.innerText.includes(${str(SECRET.username)})`);
  });

  await test('işlem yapılmazsa kasa kendiliğinden kilitlenir', async () => {
    await js("(() => { const real = Date.now; Date.now = () => real() + 6 * 60000; document.dispatchEvent(new Event('visibilitychange')); Date.now = real; })()");
    await until("!!document.querySelector('.unlock-bar')");
    await unlock(MASTER);
    await until("!document.querySelector('.unlock-bar')");
  });

  await test('javascript: adresi bağlantıya dönüşmez', async () => {
    await js("T.click('Yeni kayıt'); T.fill('Başlık', 'Kötü adres'); T.fill('Adres veya sunucu', 'javascript:alert(1)'); T.click('Kaydet')");
    await until("document.querySelectorAll('.secret').length === 2 && T.saved()");
    assert.deepEqual(await js("[...document.querySelectorAll('.secret a')].map((a) => a.getAttribute('href'))"), ['https://portal.ornek.test/yonetim']);
  });

  console.log('Dosyalar ve arama');
  await test('klasörde gezinir, metni doğru kodlamayla açar', async () => {
    await js("T.click('Dosyalar')");
    await until("document.querySelectorAll('.file-item').length === 4");
    await js("document.querySelector('[data-path=\"eski.txt\"]').click()");
    await until("T.text('.preview-text') === 'şifre ışık'");
    await js("T.click('Yolu kopyala')");
    await js("[...document.querySelectorAll('.file-preview button')].find((b) => b.textContent === 'Yolu kopyala').click()");
    await until("window.copied === 'D:\\\\Is\\\\Projeler\\\\Alfa Portal\\\\eski.txt'");
    await shot('05-dosyalar');
  });

  await test('PDF görüntüler, desteklenmeyen türü açıklar', async () => {
    await js("document.querySelector('[data-path=\"belgeler\"]').click()");
    await until("!!document.querySelector('[data-path=\"belgeler/Şartname.pdf\"]')");
    await js("document.querySelector('[data-path=\"belgeler/Şartname.pdf\"]').click()");
    await until("document.querySelector('iframe')?.src.startsWith('blob:')");
    await js("document.querySelector('[data-path=\"belgeler/veri.xlsx\"]').click()");
    await until("/önizlenemiyor/.test(T.text('.file-preview'))");
  });

  await test('Türkçe karakter farkı gözetmeden arar; şifreli alanda aramaz', async () => {
    assert.match(await search('ISIK'), /Işık Entegrasyon/);
    assert.match(await search('sartname'), /Şartname\.pdf/);
    assert.match(await search('ikinci surum'), /Toplantı/);
    assert.match(await search('portal yonet'), /Portal yönetimi/);
    assert.match(await search('svc_portal'), /sonuç yok/);
    assert.match(await search('gizli.js'), /sonuç yok/, 'node_modules taranmamalı');
    assert.match(await search('%'), /sonuç yok/, '% joker sayılmamalı');
  });

  await test('dosya içeriğinde arar, içeriği diske yazmaz', async () => {
    await search('baglanti sifresi');
    await js("T.click('Metin dosyalarının içinde de ara')");
    await until("/okuma\\.txt.*satır 2/.test(T.text('.content-search'))");
    await shot('06-arama');
    const index = Buffer.from(await js("T.base64('Projeler', '.worknote/index.json')"), 'base64').toString();
    assert.equal(index.includes('başka yerde'), false);
    await js("document.querySelector('.content-search .result').click()");
    await until("/app01/.test(T.text('.preview-text'))");
  });

  await test('metin dosyasını nota aktarır', async () => {
    await js("T.click('Nota aktar')");
    await until("document.querySelector('.note-title-input')?.value === 'okuma.txt' && T.saved()");
    assert.equal((await js("T.names('Projeler', 'Alfa Portal')")).includes('okuma.txt'), true);
  });

  console.log('Süreklilik');
  await test('sayfa yenilenince kaldığı yerden, kasa kilitli açılır', async () => {
    await js("T.click('Şifreler')");
    await page.goto(url);
    await until("T.text('.project-head h1') === 'Alfa Portal' && !!document.querySelector('.unlock-bar')");
    await unlock(MASTER);
    await until(`document.body.innerText.includes(${str(SECRET.username)})`);
  });

  await test('ayarlar menüsü bölüme götürür ve görünen bölümü işaretler', async () => {
    await js("T.click('Ayarlar')");
    const current = () => js("T.text('.settings-nav [aria-current]')");
    assert.equal(await current(), 'Genel');
    await js("T.click('Dosya taraması')");
    await until("T.text('.settings-nav [aria-current]') === 'Dosya taraması' && document.querySelector('.settings-sections').scrollTop > 0");
    await js("T.click('Vazgeç')");
    await until("!document.querySelector('dialog[open]')");
  });

  await test('ana parola değişir; eski parola artık açmaz', async () => {
    await js("T.click('Ayarlar')");
    await until("!!T.button('Ana parolayı değiştir')");
    await shot('07-ayarlar');
    await js("T.click('Ana parolayı değiştir')");
    await js(`T.fill('Şimdiki ana parola', ${str(MASTER)}); T.fill('Yeni ana parola', ${str(NEXT_MASTER)}); T.fill('Yeni ana parola (tekrar)', ${str(NEXT_MASTER)}); T.click('Parolayı değiştir')`);
    await until("document.querySelectorAll('dialog[open]').length === 1 && T.saved()");
    await js("T.click('Vazgeç'); T.click('Kasa açık')");
    await until("!!document.querySelector('.unlock-bar')");
    await unlock(MASTER);
    await until("/yanlış/.test(T.text('.unlock-bar .form-error'))");
    await until("!T.button('Kasayı aç').disabled");
    await unlock(NEXT_MASTER);
    await until(`document.body.innerText.includes(${str(SECRET.username)})`);
  });

  await test('dosya dışarıda değişmişse üzerine yazmaz, sorar', async () => {
    await js("T.click('Notlar')");
    await until("!!document.querySelector('.note-body')");
    await js(`(async () => { const bytes = Uint8Array.from(atob(await T.base64('Projeler', '.worknote/worknote.db')), (c) => c.charCodeAt(0)); await new Promise((r) => setTimeout(r, 20)); await T.put('Projeler', '.worknote/worknote.db', bytes); })()`);
    await js("T.set(document.querySelector('.note-body'), 'çakışan değişiklik'); T.click('Kaydet')");
    await until("!!T.button('Benim sürümümü yaz')");
    const before = await readDatabase();
    assert.equal(before.bytes.includes(Buffer.from('çakışan değişiklik')), false);
    await shot('08-cakisma');
    await js("T.click('Benim sürümümü yaz')");
    await until('T.saved()');
    const after = await readDatabase();
    assert.equal(after.bytes.includes(Buffer.from('çakışan değişiklik')), true);
  });

  await test('yedekten geri yükler', async () => {
    await js("T.click('Yeni not'); T.set(document.querySelector('.note-title-input'), 'Yedekten sonra'); T.click('Kaydet')");
    await until("T.saved() && /Yedekten sonra/.test(T.text('.note-list'))");
    await js("T.click('Ayarlar')");
    await until("document.querySelectorAll('.backup-list li').length > 0");
    await js("T.click('Geri yükle')");
    await until("document.querySelectorAll('dialog[open]').length === 2");
    await js("T.click('Geri yükle')");
    await until("!document.querySelector('dialog[open]') && T.saved() && !/Yedekten sonra/.test(T.text('.note-list'))");
  });

  await test('yedek sayısı sınırlı kalır', async () => {
    const names = Array.from({ length: 60 }, (_, i) => `worknote-202601${String(1 + Math.floor(i / 2)).padStart(2, '0')}-0${i % 2}0000000.db`);
    const removed = await js(`WN.Workspace.backupsToDelete(${str([...names, 'baska.db'])})`);
    assert.equal(removed.length, 20);
    assert.equal(removed.includes(names.at(-1)), false);
    assert.equal(removed.includes('baska.db'), false);
  });

  await test('yeni proje klasör açar; adı değişen klasör yeniden bağlanır', async () => {
    await js("T.click('Yeni proje'); T.fill('Proje adı', 'Kötü/ad'); T.click('Projeyi oluştur')");
    await until("/kullanılamaz/.test(T.scope().querySelector('.form-error')?.textContent)");
    await js("T.fill('Proje adı', 'Beta'); T.click('Projeyi oluştur')");
    await until("T.text('.project-head h1') === 'Beta' && T.saved()");
    assert.equal((await js("T.names('Projeler')")).includes('Beta'), true);
    await js("T.click('İlk notu yaz'); T.set(document.querySelector('.note-title-input'), 'Beta notu'); T.click('Kaydet')");
    await until("document.querySelectorAll('.note-item').length === 1 && T.saved()");
    await js("(async () => { const dir = await T.root('Projeler'); await dir.removeEntry('Beta', { recursive: true }); await dir.getDirectoryHandle('Beta 2', { create: true }); })()");
    await page.goto(url);
    await until("/bulunamadı/.test(T.text('.project-head .notice'))");
    await js("T.click('Düzenle'); T.field('Klasör').value = 'Beta 2'; T.click('Kaydet')");
    await until("!document.querySelector('dialog[open]') && !document.querySelector('.project-head .notice') && T.saved()");
    const { db } = await readDatabase();
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notes n JOIN projects p ON p.id = n.project_id WHERE p.folder = 'Beta 2'").get().n, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM projects WHERE folder LIKE 'Beta%'").get().n, 1);
  });

  console.log('Özet');
  await test('toplamlar, grafik ve tablo veritabanıyla aynı sayıları gösterir', async () => {
    await js("T.click('Özet')");
    await until("!!document.querySelector('.projects tbody tr')");
    await shot('10-ozet');
    const { db } = await readDatabase();
    const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
    const expected = [count('notes'), count('secrets')];
    const numbers = (selector) => js(`[...document.querySelectorAll(${str(selector)})].map((n) => Number(n.textContent))`);
    const total = (values) => values.reduce((sum, value) => sum + value, 0);
    assert.equal(expected[0] > 1 && expected[1] > 1, true);
    assert.deepEqual((await numbers('.stat-value')).slice(0, 3), [count("projects WHERE folder <> ''"), ...expected]);
    assert.deepEqual([total(await numbers('.projects td:nth-child(3)')), total(await numbers('.projects td:nth-child(4)'))], expected);
    await js("T.click('Tablo olarak göster')");
    assert.deepEqual([total(await numbers('.chart td:nth-child(2)')), total(await numbers('.chart td:nth-child(3)'))], expected);
    await js("T.click('Grafik olarak göster')");
    assert.equal(await js("[...document.querySelectorAll('.stack')].filter((n) => n.getBoundingClientRect().height > 0).length"), 1);
  });

  await test('grafik klavyeyle okunur', async () => {
    await js("(() => { const plot = document.querySelector('.plot'); plot.focus(); plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); })()");
    assert.match(await js("T.text('.tip')"), /\d+ not\d+ şifre/);
  });

  await test('tablo sıralanır, sayılar ilgili sekmeyi açar', async () => {
    const names = () => js("[...document.querySelectorAll('.projects tbody .link')].map((n) => n.textContent)");
    await js("document.querySelector('.sort[data-key=name]').click()");
    assert.deepEqual(await names(), ['Alfa Portal', 'Beta', 'Genel', 'Işık Entegrasyon', 'Zeta']);
    await js("document.querySelector('.sort[data-key=secrets]').click()");
    assert.equal((await names())[0], 'Alfa Portal');
    await js("document.querySelector('.projects tbody tr .count[aria-label$=\"şifre\"]').click()");
    await until("T.text('.project-head h1') === 'Alfa Portal' && !!document.querySelector('.secret-list')");
  });

  await test('hızlı not Genel altında açılır, son notlarda başa geçer', async () => {
    await js("T.click('Özet')");
    await js("T.click('Hızlı not')");
    await until("T.text('.project-head h1') === 'Genel' && document.querySelector('.note-title-input')?.value === ''");
    await js("T.set(document.querySelector('.note-title-input'), 'Hızlı <b>not</b>'); T.click('Kaydet')");
    await until("T.saved() && document.querySelectorAll('.note-item').length === 1");
    await js("T.click('Özet')");
    await until("T.text('.recent-notes strong') === 'Hızlı <b>not</b>'");
    await js("document.querySelector('.recent-notes button').click()");
    await until("document.querySelector('.note-title-input')?.value === 'Hızlı <b>not</b>'");
  });

  await test('kayıp klasör ve eski şifre uyarısı çıkar, uyarı kayda götürür', async () => {
    await js(`(async () => {
      const ws = await WN.Workspace.open(await T.root('Projeler'));
      ws.db.run("UPDATE secrets SET updated_at = '2020-01-01T00:00:00.000Z' WHERE title = 'Portal yönetimi'");
      await ws.save();
      await (await T.root('Projeler')).removeEntry('Zeta', { recursive: true });
    })()`);
    await page.goto(url);
    await until("!!document.querySelector('.project-head')");
    await js("T.click('Özet')");
    await until("document.querySelectorAll('.alerts li').length === 2");
    assert.match(await js("T.text('.alerts')"), /1 projenin klasörü bulunamadı.*Zeta.*1 şifre kaydı bir yıldır güncellenmedi.*Portal yönetimi/);
    await js("T.click('Portal yönetimi (Alfa Portal)')");
    await until("T.text('.secret.highlight strong') === 'Portal yönetimi'");
  });

  await test('yenilemede kalınan yer, yeni açılışta özet gelir', async () => {
    await page.goto(url);
    await until("T.text('.project-head h1') === 'Alfa Portal'");
    await js('sessionStorage.clear()');
    await page.goto(url);
    await until("T.text('.home h1') === 'Özet'");
  });

  console.log('Logo');
  const chooseLogo = (file) => js(`(async () => {
    const data = new DataTransfer();
    data.items.add(${file});
    const input = document.getElementById('workspace-logo');
    input.files = data.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const logoSize = () => js("(async () => { const image = document.querySelector('.side .brand img'); await image.decode(); return [image.naturalWidth, image.naturalHeight]; })()");

  await test('logo seçilir, küçültülerek veritabanına yazılır, yenilemede kalır', async () => {
    await js("T.click('Ayarlar')");
    await chooseLogo("await (async () => { const c = document.createElement('canvas'); c.width = 1600; c.height = 400; c.getContext('2d').fillRect(0, 0, 900, 400); return new File([await new Promise((r) => c.toBlob(r))], 'logo.png', { type: 'image/png' }); })()");
    await until("!!document.querySelector('.logo-preview img')");
    assert.equal(await js("document.querySelectorAll('.side .brand img').length"), 0, 'Kaydet denmeden uygulanmamalı');
    await js("T.click('Kaydet')");
    await until("!document.querySelector('dialog[open]') && T.saved() && !!document.querySelector('.side .brand img')");
    assert.deepEqual(await logoSize(), [368, 92]);
    const { db } = await readDatabase();
    assert.match(db.prepare("SELECT value FROM settings WHERE key = 'logo'").get().value, /^data:image\/png;base64,/);
    await page.goto(url);
    await until("!!document.querySelector('.side .brand img')");
    assert.deepEqual(await js("[T.text('.brand span:not(.logo-tile)'), T.text('.workspace-name')]"), ['WorkNote', 'Projeler']);
  });

  await test('SVG logo kabul edilir, içindeki betik çalışmaz; görsel olmayan dosya reddedilir', async () => {
    await js("T.click('Ayarlar')");
    const before = await js("document.querySelector('.logo-preview img').src");
    await chooseLogo("new File(['bu bir görsel değil'], 'logo.png', { type: 'image/png' })");
    await until("/görsel olarak açılamadı/.test(T.text('.toast.error'))");
    assert.equal(await js("document.querySelector('.logo-preview img').src"), before);
    await chooseLogo("new File(['<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\" width=\"10\" height=\"10\"><script>window.svg = 1; parent.svg = 1;</' + 'script><rect width=\"10\" height=\"10\"/></svg>'], 'logo.svg', { type: 'image/svg+xml' })");
    await until(`document.querySelector('.logo-preview img').src !== ${str(before)}`);
    await js("T.click('Kaydet')");
    await until("!document.querySelector('dialog[open]') && T.saved()");
    assert.deepEqual(await logoSize(), [144, 144]);
    assert.equal(await js('window.svg'), undefined);
  });

  console.log('Paylaşım ve güvenlik');
  await test('aynı HTML başka klasörde sıfırdan, bağımsız çalışır', async () => {
    await js("(async () => { await T.put('Baska Kisi', 'Proje X/a.txt', 'a'); window.pickName = 'Baska Kisi'; T.click('Çalışma alanını değiştir'); })()");
    await until("!!T.button('Başka klasör seç')");
    assert.equal(await js("document.querySelectorAll('.recent .logo-tile img').length"), 1);
    await shot('09-son-alanlar');
    await js("T.click('Başka klasör seç')");
    await until("T.text('h1') === 'Yeni çalışma alanı'");
    await js("T.click('Çalışma alanını oluştur')");
    await until("document.querySelectorAll('.project').length === 2");
    const { db } = await readDatabase('Baska Kisi');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notes').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM vault').get().n, 0);
    assert.equal(await js("document.querySelectorAll('.side .brand img').length"), 0, 'logo başka çalışma alanına taşınmamalı');
    assert.match(await js("T.text('.alerts')"), /Şifre kasası kurulmadı/);
    await openProject('Proje X');
    await js("T.click('Şifreler')");
    await until("!!T.button('Kasayı kur')");
  });

  await test('logo kaldırılınca WorkNote simgesine dönülür', async () => {
    await js("T.click('Çalışma alanını değiştir')");
    await until("!!document.querySelector('.recent .logo-tile')");
    await js("document.querySelector('.recent .logo-tile').closest('button').click()");
    await until("!!document.querySelector('.side .brand img')");
    await js("T.click('Ayarlar'); T.click('Logoyu kaldır'); T.click('Kaydet')");
    await until("!document.querySelector('dialog[open]') && T.saved() && !document.querySelector('.side .brand img')");
    assert.equal(await js("document.querySelectorAll('.side .brand svg').length"), 1);
  });

  await test('dar pencerede hiçbir sekme sayfayı taşırmaz', async () => {
    await js("T.project('Alfa Portal')");
    for (const width of [1024, 768, 480]) {
      await page.call('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
      for (const tab of ['Notlar', 'Şifreler', 'Dosyalar']) {
        await js(`T.click(${str(tab)})`);
        await until(`document.querySelector('[role=tab][aria-selected=true]').textContent === ${str(tab)}`);
        assert.deepEqual(await js("[document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight].map((n) => Math.max(n, 0))"), [0, 0], `${tab}, ${width} px`);
      }
    }
    await page.call('Emulation.clearDeviceMetricsOverride');
  });

  await test('sayfa beklenmeyen hata üretmedi', async () => {
    assert.deepEqual(page.problems, []);
  });

  await test('sayfa ağa bağlanamaz', async () => {
    assert.equal(await js(`fetch(${str(`${url}sizinti`)}).then(() => 'bağlandı', () => 'engellendi')`), 'engellendi');
  });

  await test('file:// üzerinden açılır, SQLite ve kasa çalışır', async () => {
    const local = await browser.newPage(pathToFileURL(artifact).href);
    await local.waitFor("document.querySelector('h1')?.textContent === 'Proje klasörünüzü seçin'");
    assert.equal(await local.evaluate(`(async () => {
      const db = await WN.Database.open(null);
      const vault = new WN.Vault();
      await vault.create('uzun-bir-parola');
      const sealed = await vault.encrypt('kayit', { password: 'ş' });
      const moved = await vault.decrypt('baska-kayit', sealed).then(() => 'çözüldü', () => 'reddedildi');
      return [db.value('PRAGMA user_version'), db.value("SELECT fold('ŞIĞ')"), (await vault.decrypt('kayit', sealed)).password, moved].join('|');
    })()`), '1|sig|ş|reddedildi');
    assert.deepEqual(local.problems, []);
  });
} finally {
  await browser.close();
  server.close();
  opened.forEach((db) => db.close());
  rmSync(scratch, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} test başarısız.` : '\nTüm testler geçti.');
process.exit(failed ? 1 : 0);
