// Uçtan uca test. Klasör seçici, tarayıcının özel dosya sistemindeki (OPFS) örnek klasöre yönlendirilir;
// bu tanıtıcılar gerçek klasörlerle aynı arayüzü kullanır. Gerçek klasör seçme ve izin penceresi otomatik denenemez.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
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
    /** Kayıt penceresindeki ek alanı doldurur; satır yoksa ekler. */
    extra(index, name, value) {
      const rows = () => T.scope().querySelectorAll('.extra-row');
      while (rows().length <= index) T.click('Alan ekle');
      T.set(rows()[index].querySelector('input'), name); T.set(rows()[index].querySelector('textarea'), value);
    },
    extras: () => [...T.scope().querySelectorAll('.extra-row')].map((row) => [row.querySelector('input').value, row.querySelector('textarea').value]),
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

async function openTab(label) {
  await js(`T.click(${str(label)})`);
  await until(`T.text('[role=tab][aria-selected=true]') === ${str(label)}`);
}

/** Proje kendi özetiyle açılır; tab verilirse o sekmeye geçilir. */
async function openProject(name, tab = 'Notlar') {
  await js(`T.project(${str(name)})`);
  await until(`T.text('.project-head h1') === ${str(name)} && T.text('[role=tab][aria-selected=true]') === 'Özet'`);
  if (tab !== 'Özet') await openTab(tab);
}

async function search(query) {
  await js(`T.set(document.getElementById('global-search'), ${str(query)})`);
  await new Promise((resolve) => { setTimeout(resolve, 300); }); // arama kutusu 150 ms bekler
  return js("T.text('.search-panel')");
}

const idle = (minutes) => js(`(() => { const real = Date.now; Date.now = () => real() + ${minutes} * 60000; document.dispatchEvent(new Event('visibilitychange')); Date.now = real; })()`);

async function chooseAutoLock(minutes) {
  await js(`T.click('Ayarlar'); T.field('İşlem yapılmazsa kilitle').value = ${str(minutes)}; T.click('Kaydet')`);
  await until("!document.querySelector('dialog[open]') && T.saved()");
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

  await test('gömülü yazı tipi yüklenir, uygulama stili Bootstrap\'in önüne geçer', async () => {
    const faces = await js("document.fonts.load('500 15px \"Figtree Variable\"', 'Çağrı Şişli İğdır').then((list) => list.map((face) => face.status))");
    assert.deepEqual(faces, ['loaded', 'loaded']); // latin ve latin-ext (ğ, ş, İ)
    const button = await js("(() => { const style = getComputedStyle(WN.ui.button('x', { variant: 'primary' }).appendTo('#toasts')[0]); const value = [style.color, style.backgroundColor]; $('#toasts').empty(); return value; })()");
    assert.deepEqual(button, ['rgb(255, 255, 255)', 'rgb(203, 54, 54)']);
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
    assert.deepEqual(await js("[...document.querySelectorAll('.stat')].slice(0, 4).map((n) => [n.querySelector('h2').textContent, n.querySelector('.stat-value').textContent])"), [['Proje', '3'], ['Açık iş', '0'], ['Not', '0'], ['Bilgi kaydı', '0']]);
    assert.equal(await js("document.querySelectorAll('.home .scene').length || document.querySelectorAll('symbol[id^=art-]').length"), 3, 'boş sekmelerin çizimleri dosyanın içinde olmalı, dolu sayfada çizim olmamalı');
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

  await test('nottaki adresler metnin altında link olur; aynı adres bir kez görünür', async () => {
    const links = () => js("[...document.querySelectorAll('.note-link')].map((a) => [a.textContent, a.getAttribute('href'), a.target, a.rel])");
    const body = await js("document.querySelector('.note-body').value");
    assert.deepEqual(await links(), []);
    await js("T.set(document.querySelector('.note-body'), 'Panel: https://panel.ornek.com/giris ve yine https://panel.ornek.com/giris\\njavascript:alert(1)')");
    assert.deepEqual(await links(), [['Panel', 'https://panel.ornek.com/giris', '_blank', 'noopener noreferrer']]);
    await js(`T.set(document.querySelector('.note-body'), ${str(body)})`);
    assert.equal(await js("document.querySelector('.note-links').hidden"), true);
  });

  await test('sekme değişince klavye odağı sekmede kalır, tarayıcı sekmesi sayfanın adını taşır', async () => {
    await js("document.getElementById('tab-tasks').focus(); document.getElementById('tab-tasks').click()");
    await until("T.text('[role=tab][aria-selected=true]') === 'İşler'");
    assert.deepEqual(await js('[document.activeElement.id, document.title]'), ['tab-tasks', 'Alfa Portal · WorkNote']);
    await openTab('Notlar');
  });

  console.log('Bilgiler');
  await test('şifre kaydeder; dosyada düz metin yoktur', async () => {
    await openProject('Alfa Portal');
    await js("T.click('Bilgiler')");
    await until("!!T.button('Yeni kayıt')");
    await js("T.click('Yeni kayıt')");
    await js(`T.fill('Başlık', 'Portal yönetimi'); T.fill('Adres', 'https://portal.ornek.test/yonetim'); T.fill('Kullanıcı adı', ${str(SECRET.username)}); T.fill('Şifre', ${str(SECRET.password)}); T.fill('Ek bilgi', ${str(SECRET.extra)}); T.click('Kaydet')`);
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
    await until(`T.text('.secret-extra dt') === 'Ek bilgi' && T.text('.secret-extra code') === ${str(SECRET.extra)}`);
    await js("T.click('Kopyala: Ek bilgi')");
    await until(`window.copied === ${str(SECRET.extra)}`);
    await shot('03-bilgiler');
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

  await test('kasa varsayılan olarak kendiliğinden kilitlenmez; süre seçilince kilitlenir', async () => {
    await idle(600);
    assert.equal(await js("!!T.button('Kasa açık')"), true);
    await chooseAutoLock('5');
    await idle(4);
    assert.equal(await js("!!T.button('Kasa açık')"), true);
    await idle(6);
    await until("!!document.querySelector('.unlock-bar')");
    await unlock(MASTER);
    await until("!document.querySelector('.unlock-bar')");
    await chooseAutoLock('0');
    await idle(600);
    assert.equal(await js("!!T.button('Kasa açık')"), true);
  });

  await test('javascript: adresi bağlantıya dönüşmez', async () => {
    await js("T.click('Yeni kayıt'); T.fill('Başlık', 'Kötü adres'); T.fill('Adres', 'javascript:alert(1)'); T.click('Kaydet')");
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

  await test('bozuk görselde boş çerçeve yerine açıklama görünür', async () => {
    await js("T.put('Projeler', 'Alfa Portal/bozuk.png', 'x')");
    await openTab('Dosyalar');
    await until("!!document.querySelector('[data-path=\"bozuk.png\"]')");
    await js("document.querySelector('[data-path=\"bozuk.png\"]').click()");
    await until("/Görsel açılamadı/.test(T.text('.file-preview'))");
    await js("T.dir('Projeler', 'Alfa Portal').then((dir) => dir.removeEntry('bozuk.png'))");
    await openTab('Notlar');
  });

  console.log('Süreklilik');
  await test('sayfa yenilenince kaldığı yerden, kasa açık açılır', async () => {
    await js("T.click('Bilgiler')");
    await page.goto(url);
    await until(`T.text('.project-head h1') === 'Alfa Portal' && document.body.innerText.includes(${str(SECRET.username)})`);
    assert.equal(await js("!!document.querySelector('.unlock-bar')"), false);
    assert.equal((await js('JSON.stringify(sessionStorage)')).includes(MASTER), false, 'ana parola oturuma yazılmamalı');
  });

  await test('kilitlenen kasa yenilemeden sonra da kilitli kalır', async () => {
    await js("T.click('Kasa açık')");
    await until("!!document.querySelector('.unlock-bar')");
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
    await page.goto(url);
    await until("T.text('.project-head h1') === 'Alfa Portal' && !!T.button('Kasa açık')", 'parola değişince oturum sürer');
    await js("T.click('Kasa açık')");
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

  await test('dışarıdaki değişiklik yüklenince kasa açık kalır', async () => {
    await js(`(async () => { const bytes = Uint8Array.from(atob(await T.base64('Projeler', '.worknote/worknote.db')), (c) => c.charCodeAt(0)); await new Promise((r) => setTimeout(r, 20)); await T.put('Projeler', '.worknote/worknote.db', bytes); window.dispatchEvent(new Event('focus')); })()`);
    await until("[...document.querySelectorAll('.notification')].some((n) => /Diskteki sürüm yüklendi/.test(n.textContent))");
    assert.equal(await js("!!T.button('Kasa açık')"), true);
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
    await openTab('Notlar');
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
  await test('projeler kart olarak gelir; kart ve üstündeki sayılar projeyi açar, tablo seçimi kalıcıdır', async () => {
    await js("T.click('Özet')");
    await until("!!document.querySelector('.project-card')");
    await shot('10-ozet');
    assert.deepEqual((await js("[...document.querySelectorAll('.project-card .link')].map((n) => n.textContent)")).toSorted(), ['Alfa Portal', 'Beta', 'Genel', 'Işık Entegrasyon', 'Zeta'].toSorted());
    const card = (name) => `[...document.querySelectorAll('.project-card')].find((n) => n.querySelector('.link').textContent === ${str(name)})`;
    assert.deepEqual(await js(`[${card('Alfa Portal')}.querySelector('.status').textContent, ${card('Genel')}.querySelector('.status'), ${card('Beta')}.querySelector('.project-progress').textContent]`), ['Geliştirmede', null, 'Henüz iş yok']);
    await js(`${card('Alfa Portal')}.querySelector('.count[aria-label$="bilgi"]').click()`);
    await until("T.text('.project-head h1') === 'Alfa Portal' && !!document.querySelector('.secret-list')");
    await js("T.click('Özet')");
    await until("!!document.querySelector('.project-card')");
    await js(`${card('Beta')}.querySelector('.project-progress').click()`);
    await until("T.text('.project-head h1') === 'Beta'");
    await js("T.click('Özet')");
    await until("!!document.querySelector('.project-card')");
    await js("T.click('Projeleri tablo olarak göster')");
    await page.goto(url);
    await until("!!document.querySelector('.projects tbody tr')", 'tablo seçimi yenilemede kalmalı');
    assert.equal(await js("document.querySelectorAll('.project-card').length"), 0);
  });

  await test('toplamlar, grafik ve tablo veritabanıyla aynı sayıları gösterir', async () => {
    const { db } = await readDatabase();
    const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
    const expected = [count('notes'), count('secrets')];
    const numbers = (selector) => js(`[...document.querySelectorAll(${str(selector)})].map((n) => Number(n.textContent))`);
    const total = (values) => values.reduce((sum, value) => sum + value, 0);
    assert.equal(expected[0] > 1 && expected[1] > 1, true);
    assert.deepEqual((await numbers('.stat-value')).slice(0, 4), [count("projects WHERE folder <> ''"), count("tasks WHERE status <> 'done'"), ...expected]);
    assert.deepEqual([total(await numbers('.projects td:nth-child(4)')), total(await numbers('.projects td:nth-child(5)'))], expected);
    await js("T.click('Tablo olarak göster')");
    assert.deepEqual([total(await numbers('.chart td:nth-child(2)')), total(await numbers('.chart td:nth-child(3)'))], expected);
    await js("T.click('Grafik olarak göster')");
    assert.equal(await js("[...document.querySelectorAll('.stack')].filter((n) => n.getBoundingClientRect().height > 0).length"), 1);
  });

  await test('grafik klavyeyle okunur', async () => {
    await js("(() => { const plot = document.querySelector('.plot'); plot.focus(); plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); })()");
    assert.match(await js("T.text('.tip')"), /\d+ not\d+ bilgi/);
  });

  await test('tablo sıralanır, sayılar ilgili sekmeyi açar', async () => {
    const names = () => js("[...document.querySelectorAll('.projects tbody .link')].map((n) => n.textContent)");
    await js("document.querySelector('.sort[data-key=name]').click()");
    assert.deepEqual(await names(), ['Alfa Portal', 'Beta', 'Genel', 'Işık Entegrasyon', 'Zeta']);
    await js("document.querySelector('.sort[data-key=secrets]').click()");
    assert.equal((await names())[0], 'Alfa Portal');
    await js("document.querySelector('.projects tbody tr .count[aria-label$=\"bilgi\"]').click()");
    await until("T.text('.project-head h1') === 'Alfa Portal' && !!document.querySelector('.secret-list')");
  });

  await test('proje durumu değişince menü, başlık ve özet birlikte güncellenir', async () => {
    const icons = (selector) => js(`document.querySelector(${str(selector)}).getAttribute('href')`);
    await js("T.click('Düzenle')");
    assert.deepEqual(await js("[...T.field('Durum').options].map((n) => n.textContent)"), ['Planlandı', 'Geliştirmede', 'Testte', 'Canlıda', 'Beklemede', 'Tamamlandı']);
    assert.equal(await js("T.field('Durum').selectedOptions[0].textContent"), 'Geliştirmede');
    await js("T.field('Durum').value = 'testing'; T.click('Kaydet')");
    await until("!document.querySelector('dialog[open]') && T.saved() && T.text('.project-head .status') === 'Testte'");
    assert.deepEqual([await icons('.project[aria-current] use'), await js("document.querySelector('.project-head .status .dot').className")], ['#i-folder', 'dot testing'], 'menüde simge aynı kalır, durumu başlıktaki nokta gösterir');
    assert.equal(await js("document.querySelector('.project[aria-current]').title.split('\\n')[0]"), 'Testte');
    assert.equal((await readDatabase()).db.prepare("SELECT status FROM projects WHERE name = 'Alfa Portal'").get().status, 'testing');
    await js("T.click('Özet')");
    await until("!!document.querySelector('.split-legend')");
    assert.deepEqual(await js("[...document.querySelectorAll('.split-legend li')].map((n) => n.textContent)"), ['Geliştirmede3', 'Testte1']);
    await js("document.querySelector('.sort[data-key=status]').click()");
    assert.deepEqual((await js("[...document.querySelectorAll('.projects tbody tr')].map((n) => n.children[1].textContent)")).slice(-2), ['Testte', '']);
    assert.deepEqual(await js("[document.querySelectorAll('.donut .slice').length, T.text('.donut-center strong')]"), [2, '4'], 'halkada durum başına bir dilim, ortasında toplam');
    await js("document.querySelector('.donut .slice.series-testing').dispatchEvent(new PointerEvent('pointerenter'))");
    assert.deepEqual(await js("[T.text('.split-legend li.active'), document.querySelectorAll('.slice.dim').length]"), ['Testte1', 1]);
    await js("T.click('Projeleri kart olarak göster')");
    await until("!!document.querySelector('.project-card')");
  });

  await test('hızlı not Genel altında açılır, son notlarda başa geçer', async () => {
    await js("T.click('Özet')");
    await js("T.click('Hızlı not')");
    await until("T.text('.project-head h1') === 'Genel' && document.querySelector('.note-title-input')?.value === ''");
    await js("T.set(document.querySelector('.note-title-input'), 'Hızlı <b>not</b>'); T.click('Kaydet')");
    await until("T.saved() && document.querySelectorAll('.note-item').length === 1");
    await js("T.click('Özet')");
    await until("T.text('.records strong') === 'Hızlı <b>not</b>'");
    await js("document.querySelector('.records button').click()");
    await until("document.querySelector('.note-title-input')?.value === 'Hızlı <b>not</b>'");
  });

  await test('kayıp klasör ve eski bilgi kaydı uyarısı çıkar, uyarı kayda götürür', async () => {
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
    assert.match(await js("T.text('.alerts')"), /1 projenin klasörü bulunamadı.*Zeta.*1 bilgi kaydı bir yıldır güncellenmedi.*Portal yönetimi/);
    await js("T.click('Portal yönetimi' + 'Alfa Portal')");
    await until("T.text('.secret.highlight strong') === 'Portal yönetimi'");
  });

  await test('yenilemede kalınan yer, yeni açılışta özet gelir', async () => {
    await page.goto(url);
    await until("T.text('.project-head h1') === 'Alfa Portal'");
    await js('sessionStorage.clear()');
    await page.goto(url);
    await until("T.text('.home h1') === 'Özet'");
  });

  console.log('Proje özeti');
  const links = () => js("[...document.querySelectorAll('.quick-links strong')].map((n) => n.textContent)");
  const storedLinks = async () => (await readDatabase()).db.prepare('SELECT title FROM links ORDER BY position').all().map((row) => row.title);
  const addLink = async (url, title, count) => {
    await js(`T.click('Link ekle'); T.fill('Adres', ${str(url)}); T.fill('Başlık', ${str(title)}); T.click('Kaydet')`);
    await until(`!document.querySelector('dialog[open]') && T.saved() && document.querySelectorAll('.quick-links li').length === ${count}`);
  };
  const mouse = (type, { x, y }) => page.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  const center = (title) => js(`(() => { const box = [...document.querySelectorAll('.quick-links li')].find((n) => n.querySelector('strong').textContent === ${str(title)}).getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`);

  await test('proje kendi özetiyle açılır; kartlar kayıtlara götürür', async () => {
    await openProject('Alfa Portal', 'Özet');
    await until("/eski\\.txt/.test(T.text('.overview-grid'))"); // dosya kartı sonradan dolar
    const { db } = await readDatabase();
    const titles = db.prepare("SELECT n.title FROM notes n JOIN projects p ON p.id = n.project_id WHERE p.name = 'Alfa Portal'").all().map((row) => row.title);
    for (const title of [...titles, 'Portal yönetimi', 'eski.txt']) assert.equal(await js(`T.text('.overview-grid').includes(${str(title)})`), true, title);
    await js("[...document.querySelectorAll('.records button')].find((n) => /Portal yönetimi/.test(n.textContent)).click()");
    await until("T.text('.secret.highlight strong') === 'Portal yönetimi'");
    await openProject('Alfa Portal', 'Özet');
    await until("/eski\\.txt/.test(T.text('.overview-grid'))"); // dosya kartı sonradan dolar
    await js("[...document.querySelectorAll('.overview-grid button')].find((n) => n.querySelector('strong')?.textContent === 'okuma.txt' && n.querySelector('[href=\"#i-file-text\"]')).click()");
    await until("/app01/.test(T.text('.preview-text'))");
  });

  await test('link ekler; şemasız adresi tamamlar, tehlikeli adresi reddeder', async () => {
    await openProject('Alfa Portal', 'Özet');
    await js("T.click('Link ekle'); T.fill('Adres', 'javascript:alert(1)'); T.click('Kaydet')");
    await until("/Geçerli bir web adresi/.test(T.scope().querySelector('.form-error')?.textContent)");
    await js("T.fill('Adres', 'file:///C:/gizli.txt'); T.click('Kaydet')");
    await until("/Geçerli bir web adresi/.test(T.scope().querySelector('.form-error')?.textContent)");
    await js("T.click('Vazgeç')");
    await addLink('test.ornek.com/giris/', '', 1);
    await addLink('http://10.0.0.5:8080', 'Jenkins <b>x</b>', 2);
    await addLink('https://git.ornek.com/alfa?tab=1', 'Kod deposu', 3);
    assert.deepEqual(await links(), ['test.ornek.com/giris', 'Jenkins <b>x</b>', 'Kod deposu']);
    assert.deepEqual(await js("[...document.querySelectorAll('.quick-links a')].map((a) => [a.getAttribute('href'), a.target, a.rel])"), [
      ['https://test.ornek.com/giris/', '_blank', 'noopener noreferrer'], ['http://10.0.0.5:8080/', '_blank', 'noopener noreferrer'], ['https://git.ornek.com/alfa?tab=1', '_blank', 'noopener noreferrer']]);
    assert.equal(await js("document.querySelector('.links').getBoundingClientRect().top < document.querySelector('.overview-grid').getBoundingClientRect().top"), true);
  });

  await test('fareyle sürüklenince sıra değişir, kaydedilir ve link açılmaz', async () => {
    await js("window.clicks = []; window.addEventListener('click', (event) => setTimeout(() => window.clicks.push(event.defaultPrevented)), true)");
    const [from, to] = [await center('Kod deposu'), await center('test.ornek.com/giris')];
    await mouse('mousePressed', from);
    await mouse('mouseMoved', { x: from.x - 20, y: from.y });
    await mouse('mouseMoved', to);
    assert.deepEqual(await links(), ['Kod deposu', 'test.ornek.com/giris', 'Jenkins <b>x</b>']);
    await shot('12-link-surukleme');
    await mouse('mouseReleased', to);
    await until('T.saved()');
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    assert.equal((await js('window.clicks')).includes(false), false, 'bırakınca link açılmamalı');
    assert.deepEqual(await storedLinks(), ['Kod deposu', 'test.ornek.com/giris', 'Jenkins <b>x</b>']);
  });

  await test('Esc sürüklemeyi geri alır; ok tuşları taşır; sıra yenilemede kalır', async () => {
    const [from, to] = [await center('Kod deposu'), await center('Jenkins <b>x</b>')];
    await mouse('mousePressed', from);
    await mouse('mouseMoved', { x: from.x + 20, y: from.y });
    await mouse('mouseMoved', to);
    assert.equal((await links()).at(-1), 'Kod deposu');
    await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await mouse('mouseReleased', to);
    assert.deepEqual(await links(), ['Kod deposu', 'test.ornek.com/giris', 'Jenkins <b>x</b>']);
    await js("document.querySelectorAll('.grip')[2].focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))");
    assert.match(await js("document.activeElement.getAttribute('aria-label')"), /^Jenkins.*2\/3/);
    await until('T.saved()');
    const expected = ['Kod deposu', 'Jenkins <b>x</b>', 'test.ornek.com/giris'];
    assert.deepEqual(await storedLinks(), expected);
    await page.goto(url);
    await until("document.querySelectorAll('.quick-links li').length === 3");
    assert.deepEqual(await links(), expected);
  });

  await test('kayıtlardaki adresler seçilerek linke dönüşür', async () => {
    await openTab('Notlar');
    await js("T.click('Yeni not'); T.set(document.querySelector('.note-title-input'), 'Ortamlar'); T.set(document.querySelector('.note-body'), '- UAT ortamı: https://uat.ornek.com/panel.\\n(http://10.0.0.5:8080)\\nhttps://uat.ornek.com/panel'); T.click('Kaydet')");
    await until('T.saved()');
    await openProject('Alfa Portal', 'Özet');
    await js("T.click('Kayıtlardan seç (2)')");
    assert.deepEqual(await js("[...document.querySelectorAll('.pick-list label')].map((n) => [...n.querySelectorAll('strong, small')].map((m) => m.textContent))"), [
      ['Portal yönetimi', 'portal.ornek.test/yonetim · Bilgiler'], ['UAT ortamı', 'uat.ornek.com/panel · Not: Ortamlar']]);
    await js("T.click('Seçilenleri ekle')");
    await until("/En az bir adres/.test(T.scope().querySelector('.form-error')?.textContent)");
    await js("document.querySelectorAll('.pick-list input')[1].click(); T.click('Seçilenleri ekle')");
    await until("!document.querySelector('dialog[open]') && T.saved() && document.querySelectorAll('.quick-links li').length === 4");
    assert.equal((await links()).at(-1), 'UAT ortamı');
    assert.equal(await js("!!T.button('Kayıtlardan seç (1)')"), true);
    await shot('11-proje-ozeti');
  });

  await test('link düzenlenir, silinir ve aramada doğrudan açılır', async () => {
    await js("document.querySelectorAll('.quick-links [aria-label=\"Linki düzenle\"]')[0].click(); T.fill('Başlık', 'Alfa kaynak kodu'); T.click('Kaydet')");
    await until("!document.querySelector('dialog[open]') && T.saved() && T.text('.quick-links strong') === 'Alfa kaynak kodu'");
    await js("document.querySelectorAll('.quick-links [aria-label=\"Linki düzenle\"]')[1].click(); T.click('Linki sil')");
    await until("document.querySelectorAll('dialog[open]').length === 2");
    await js("T.click('Linki sil')");
    await until("!document.querySelector('dialog[open]') && T.saved() && document.querySelectorAll('.quick-links li').length === 3");
    assert.deepEqual(await storedLinks(), ['Alfa kaynak kodu', 'test.ornek.com/giris', 'UAT ortamı']);
    assert.match(await search('kaynak kodu'), /Linkler.*Alfa kaynak kodu.*Alfa Portal · git\.ornek\.com\/alfa/);
    assert.equal(await js("document.querySelector('.search-panel a.result').href"), 'https://git.ornek.com/alfa?tab=1');
    await js("T.set(document.getElementById('global-search'), '')");
  });

  await test('sabitlenenler kendi içinde sıralanır; görünmeyen projelerin yeri korunur, yeni ve grup değiştiren proje sona gelir', async () => {
    assert.deepEqual(await js(`(async () => {
      const repo = new WN.Repository(await WN.Database.open(null));
      const ids = Object.fromEntries(['', 'A', 'B', 'C', 'D', 'E'].map((name) => [name, repo.addProject(name, name || 'Genel')]));
      const set = (name, values) => repo.updateProject(ids[name], { ...repo.project(ids[name]), ...values });
      const move = (name, ...shown) => repo.moveProject(ids[name], shown.map((other) => ids[other]));
      const order = () => repo.projects().map((project) => project.folder || '-').join('');
      const result = [order()];
      set('D', { pinned: true }); set('E', { pinned: true });
      move('E', 'E', 'D');
      result.push(order());
      move('C', 'C', 'A');           // B listede görünmüyor
      result.push(order());
      repo.addProject('AA', 'AA');   // sıralanmış listede yeni proje
      result.push(order());
      set('E', { pinned: false });
      set('C', { status: 'live' });  // başka bir düzenleme sırayı bozmaz
      result.push(order());
      return result;
    })()`), ['-ABCDE', '-EDABC', '-EDCAB', '-EDCABAA', '-DCABAAE']);
  });

  await test('eski veritabanı kayıtları korunarak yükselir; linki olan proje boş sayılmaz', async () => {
    assert.deepEqual(await js(`(async () => {
      const old = await WN.Database.open(null);
      const id = new WN.Repository(old).addProject('Eski', 'Eski');
      new WN.Repository(old).saveNote({ project_id: id, title: 'Eski not', body: '', pinned: 0 });
      old.run('DROP TABLE links');
      old.run('DROP TABLE tasks');
      old.run('DROP TABLE journal');
      for (const table of ['snippets', 'templates', 'environment_secrets', 'releases', 'environments']) old.run('DROP TABLE ' + table);
      old.run('ALTER TABLE projects DROP COLUMN logo');
      old.run('ALTER TABLE projects DROP COLUMN position');
      old.run('PRAGMA user_version = 1');
      const db = await WN.Database.open(old.export());
      const repo = new WN.Repository(db);
      const other = repo.addProject('Yeni', 'Yeni');
      const before = repo.isEmpty(other);
      repo.addLinks(other, [{ title: 'a', url: 'https://a.test/' }]);
      const result = [db.value('PRAGMA user_version'), repo.notes(id)[0].title, before, repo.isEmpty(other)];
      repo.deleteProject(other);
      return [...result, db.value('SELECT COUNT(*) FROM links')];
    })()`), [12, 'Eski not', true, false, 0]);
  });

  await test('üç durumlu eski veritabanı altı duruma geçer; durum, not, şifre ve etiketler kalır', async () => {
    assert.deepEqual(await js(`(async () => {
      const old = await WN.Database.open(null);
      const repo = new WN.Repository(old);
      old.run('ALTER TABLE projects DROP COLUMN status');
      old.run("ALTER TABLE projects ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'waiting', 'done'))");
      old.run('DROP TABLE tasks');
      old.run('DROP TABLE journal');
      for (const table of ['snippets', 'templates', 'environment_secrets', 'releases', 'environments']) old.run('DROP TABLE ' + table);
      old.run('ALTER TABLE projects DROP COLUMN logo');
      old.run('ALTER TABLE projects DROP COLUMN position');
      old.run('PRAGMA user_version = 2');
      for (const status of ['active', 'waiting', 'done']) {
        const id = repo.addProject(status, status);
        repo.updateProject(id, { ...repo.project(id), status, tags: ['etiket'] });
        repo.saveNote({ project_id: id, title: 'Not', body: '', pinned: 0 });
        old.run("INSERT INTO secrets (id, project_id, title, kind, iv, payload, created_at, updated_at) VALUES (?, ?, 'Kayıt', 'web', x'00', x'00', '', '')", [id, id]);
      }
      const db = await WN.Database.open(old.export());
      const upgraded = new WN.Repository(db);
      const rows = upgraded.projects().map((project) => [project.name, project.status, project.tags.length, upgraded.counts(project.id).notes, upgraded.counts(project.id).secrets].join(' '));
      const [project] = upgraded.projects();
      for (const status of ['planned', 'active', 'testing', 'live', 'waiting', 'done']) upgraded.updateProject(project.id, { ...project, status });
      let invalid = 'kabul edildi';
      try { upgraded.updateProject(project.id, { ...project, status: 'baska' }); } catch { invalid = 'reddedildi'; }
      return [...rows, invalid, db.all('PRAGMA foreign_key_check').length];
    })()`), ['active active 1 1 1', 'done done 1 1 1', 'waiting waiting 1 1 1', 'reddedildi', 0]);
  });

  console.log('İşler');
  const storedTasks = async () => (await readDatabase()).db.prepare('SELECT t.*, p.name AS project FROM tasks t JOIN projects p ON p.id = t.project_id ORDER BY t.created_at').all();
  const taskGroups = () => js("Object.fromEntries([...document.querySelectorAll('.task-group')].map((n) => [n.dataset.group, [...n.querySelectorAll('[data-control=title]')].map((m) => m.textContent)]))");
  const inTask = (title, control) => `[...document.querySelectorAll('.task')].find((n) => n.querySelector('[data-control=title]').textContent === ${str(title)}).querySelector('[data-control=${control}]')`;
  const setTaskStatus = (title, value) => js(`(() => { const node = ${inTask(title, 'status')}; node.value = ${str(value)}; node.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const addTask = async (title) => {
    await js(`T.set(document.querySelector('.task-add input'), ${str(title)}); document.querySelector('.task-add').requestSubmit()`);
    await until(`T.saved() && [...document.querySelectorAll('[data-control=title]')].some((n) => n.textContent === ${str(title)})`);
  };
  const dialogClosed = () => until("!document.querySelector('dialog') && T.saved()");
  const day = (offset) => js(`(() => { const date = new Date(); date.setDate(date.getDate() + ${offset}); return WN.dayKey(date); })()`);
  const press = (key, extra = '') => js(`(() => { const event = new KeyboardEvent('keydown', { key: ${str(key)}, ctrlKey: true, bubbles: true, cancelable: true, ${extra} }); (document.activeElement ?? document.body).dispatchEvent(event); return event.defaultPrevented; })()`);

  await test('sekmeden iş eklenir, işaretlenince biter, geri alınır', async () => {
    await openProject('Alfa Portal', 'İşler');
    assert.equal(await js("!!document.querySelector('.tasks .empty')"), true);
    await addTask('Oturum hatası <b>x</b>');
    await addTask('Yayın notları');
    assert.deepEqual(await taskGroups(), { todo: ['Oturum hatası <b>x</b>', 'Yayın notları'] });
    assert.equal(await js("document.getElementById('tab-tasks').dataset.count"), '2');
    await js(`${inTask('Yayın notları', 'check')}.click()`);
    await until('T.saved()');
    assert.deepEqual(await taskGroups(), { todo: ['Oturum hatası <b>x</b>'], done: ['Yayın notları'] });
    assert.equal(await js("document.getElementById('tab-tasks').dataset.count"), '1');
    assert.equal((await storedTasks())[1].done_at !== null, true);
    await js(`${inTask('Yayın notları', 'check')}.click()`);
    await until('T.saved()');
    assert.deepEqual((await storedTasks()).map((row) => [row.status, row.done_at]), [['todo', null], ['todo', null]]);
  });

  await test('Bekliyor kimden ne beklendiğini sorar; vazgeçilince durum değişmez', async () => {
    await setTaskStatus('Yayın notları', 'waiting');
    await until("document.activeElement === T.field('Kimden, ne bekleniyor?')");
    await js("T.click('Vazgeç')");
    await dialogClosed();
    assert.equal(await js(`${inTask('Yayın notları', 'status')}.value`), 'todo');
    await setTaskStatus('Yayın notları', 'waiting');
    await js("T.fill('Kimden, ne bekleniyor?', 'Test ekibinden onay'); T.click('Kaydet')");
    await dialogClosed();
    assert.deepEqual((await taskGroups()).waiting, ['Yayın notları']);
    assert.match(await js("T.text('[data-group=waiting] .task-meta')"), /Beklenen: Test ekibinden onay/);
  });

  await test('iş penceresi boş adı ve tehlikeli adresi reddeder, tarih ve linki kaydeder', async () => {
    await js(`${inTask('Oturum hatası <b>x</b>', 'title')}.click()`);
    await js("T.fill('İş', ' '); T.click('Kaydet')");
    await until("/İşin adını/.test(T.scope().querySelector('.form-error')?.textContent)");
    await js("T.fill('İş', 'Oturum hatası'); T.fill('Talep linki', 'javascript:alert(1)'); T.click('Kaydet')");
    await until("/Geçerli bir web adresi/.test(T.scope().querySelector('.form-error')?.textContent)");
    await js(`T.fill('Talep linki', 'talep.ornek.com/ALFA-1'); T.fill('Son tarih', ${str(await day(-2))}); T.scope().querySelector('[type=checkbox]').click(); T.click('Kaydet')`);
    await dialogClosed();
    const [task] = await storedTasks();
    assert.deepEqual([task.title, task.url, task.due, task.priority], ['Oturum hatası', 'https://talep.ornek.com/ALFA-1', await day(-2), 1]);
    assert.equal(await js("T.text('.task-day.late')"), '2 gün gecikti');
  });

  await test('dal adı ve commit başlığı yazılan işten üretilir; numara yoksa yalnızca ad kalır', async () => {
    assert.deepEqual(await js(`(() => {
      const { formats, branch, commit, numberIn } = WN.naming;
      const task = (title, ticket = '', url = '') => ({ title, ticket, url });
      const both = (...values) => [branch(formats.branch, task(...values)), commit(formats.commit, task(...values))];
      return [
        both('IŞIK girişi: açılmıyor!', '1432'), both('#1432 - Giriş', '1432'), both('Giriş'), both('Giriş', '', 'https://j.ornek.com/browse/PORTAL-12'), both('!!!', '5'),
        [branch('../{no} ~{başlık}.lock', task('Ad', '5')), commit('feat({no}): {title}', task('Ad'))],
        ['https://x.com/a/issues/12?page=3', 'https://x.com/boards/4?selectedIssue=ABC-7', 'https://x.com/_boards?workitem=88', 'https://x.com/giris-2'].map(numberIn),
      ];
    })()`), [
      ['feature/1432-isik-girisi-acilmiyor', 'IŞIK girişi: açılmıyor! (#1432)'], ['feature/1432-giris', 'Giriş (#1432)'], ['feature/giris', 'Giriş'],
      ['feature/PORTAL-12-giris', 'Giriş (PORTAL-12)'], ['feature/5', '!!! (#5)'],
      ['5-ad', 'feat: Ad'],
      ['12', 'ABC-7', '88', ''],
    ]);
  });

  await test('dal adı ve commit başlığı işten kopyalanır, biçimi Ayarlar\'dan değişir', async () => {
    const names = () => js("[...document.querySelectorAll('.copy-line > span')].map((n) => n.textContent)");
    const copyFromRow = (label) => js(`(() => { window.copied = null; [...document.querySelectorAll('.task')].find((n) => n.textContent.includes('Oturum hatası')).querySelector('[aria-label="${label}"]').click(); return window.copied; })()`);
    await js(`${inTask('Oturum hatası', 'title')}.click()`);
    assert.deepEqual(await names(), ['feature/ALFA-1-oturum-hatasi', 'Oturum hatası (ALFA-1)'], 'numara linkten gelir');
    assert.equal(await js("T.field('Talep no').placeholder"), 'ALFA-1');
    await js("T.fill('Talep no', '#1432')");
    assert.deepEqual(await names(), ['feature/1432-oturum-hatasi', 'Oturum hatası (#1432)']);
    await js("T.click('Dal adını kopyala')");
    assert.equal(await js('window.copied'), 'feature/1432-oturum-hatasi', 'kaydetmeden kopyalanır');
    await js("T.click('Kaydet')");
    await dialogClosed();
    assert.deepEqual((await storedTasks()).map((row) => row.ticket), ['1432', '']);
    assert.equal(await js("T.text('.task-meta a')"), '#1432');
    assert.equal(await copyFromRow('Commit başlığını kopyala'), 'Oturum hatası (#1432)');
    assert.match(await search('1432'), /İşler.*Oturum hatası/);
    await js("T.set(document.getElementById('global-search'), '')");

    await js("T.click('Ayarlar'); T.fill('Dal adı', 'ozellik/yeni'); T.click('Kaydet')");
    await until("/geçmeli/.test(T.scope().querySelector('.form-error')?.textContent)");
    await js("T.fill('Dal adı', 'ozellik/{başlık}_{no}')");
    assert.match(await js("T.text('.settings')"), /Örnek: ozellik\/giris-ekrani-acilmiyor_1432/);
    await js("T.click('Kaydet')");
    await dialogClosed();
    assert.equal(await copyFromRow('Dal adını kopyala'), 'ozellik/oturum-hatasi_1432');
    await js("T.click('Ayarlar'); T.fill('Dal adı', ''); T.click('Kaydet')");
    await dialogClosed();
    assert.equal(await copyFromRow('Dal adını kopyala'), 'feature/1432-oturum-hatasi', 'boş biçim ilk hâline döner');
  });

  await test('Ctrl+I her ekranda iş ekler; açık, kaydedilmemiş nota dokunmaz', async () => {
    await openTab('Notlar');
    await js("T.set(document.querySelector('.note-body'), 'yarım kalan yazı')");
    assert.equal(await press('I', 'shiftKey: true'), false, 'Ctrl+Shift+I tarayıcıya kalmalı');
    assert.equal(await press('ı'), true);
    assert.equal(await js("T.field('Proje').selectedOptions[0].textContent"), 'Alfa Portal');
    await js("T.fill('İş', 'Nottan eklenen'); T.click('İşi ekle')");
    await dialogClosed();
    assert.deepEqual(await js("[document.querySelector('.note-body').value, document.getElementById('tab-tasks').dataset.count]"), ['yarım kalan yazı', '3']);
    await js("T.click('Kaydet')");
    await until('T.saved()');
  });

  await test('Bugün sayfası bütün projelerin işlerini gruplar, menü geciken ve bugünküleri sayar', async () => {
    await js("document.querySelector('.home-link').click()"); // adının yanında sayı da var
    await until("T.text('.home h1') === 'Bugün'");
    await press('i');
    assert.deepEqual(await js("[T.field('Proje').selectedOptions[0].textContent, T.field('Son tarih').value]"), ['Genel', await day(0)]);
    await js("T.fill('İş', 'Durum toplantısı'); T.click('İşi ekle')");
    await dialogClosed();
    assert.deepEqual(await taskGroups(), { late: ['Oturum hatası'], today: ['Durum toplantısı'], waiting: ['Yayın notları'], undated: ['Nottan eklenen'] });
    assert.deepEqual(await js("[...document.querySelectorAll('.focus button.stat')].map((n) => [n.querySelector('.stat-value').textContent, n.disabled])"), [['1', false], ['1', false], ['0', true], ['1', false]], 'geciken, bugün, devam eden, bekleyen');
    assert.equal(await js("T.text('.focus .stat.done .stat-value')"), '0/2');
    assert.deepEqual(await js("[document.querySelector('.nav-count').title, document.querySelector('.nav-item[aria-current]').firstElementChild.nextSibling.textContent]"), ['1 geciken, 1 bugün', 'Bugün']);
    await js(`${inTask('Durum toplantısı', 'check')}.click()`);
    await until('T.saved()');
    assert.deepEqual((await taskGroups()).done, ['Durum toplantısı']);
    assert.equal(await js("T.text('.focus .stat.done .stat-value')"), '1/2', 'biten iş sayaçta görünmeli');
    await shot('13-bugun');
    await page.goto(url);
    await until("T.text('.home h1') === 'Bugün'", 'yenilemede Bugün sayfasında kalmalı');
  });

  await test('portaldan yapıştırılan yemek listesi güne göre ayrılır, oklar menüsü olan günlerde gezer', async () => {
    const months = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    const days = [await day(0), await day(3), await day(4)];
    const heading = (key) => { const [year, month, date] = key.split('-'); return `${date} ${months[month - 1]} ${year}\nCuma\t\n`; };
    const copied = `Ana Sayfa / Yemek Listesi\nMisafir Wifi Şifresi:\n12345\nTarih\tMenü\tSalata Bar\n${heading(days[0])}TARHANA ÇORBA 180 KCAL\nPİRİNÇ PİLAVI 280 KCAL\nSALATA BAR\n\t\nTOPLAM 460 KCAL\n\n`
      + `${heading(days[1])}29 EKİM CUMHURİYET BAYRAMI\n\n${heading(days[2])}MERCİMEK ÇORBA\nAYRAN 80 KCAL\n\t\nSALATA BAR\nTOPLAM 80 KCAL\n\n© Türk Kızılay. Tüm hakları saklıdır.\n`;
    const menu = () => js("[[...document.querySelectorAll('.meal-menu li:not(.meal-total)')].map((n) => n.textContent), T.text('.meal-total'), document.querySelector('.meal-nav input').value]");
    await js("T.click('Listeyi al'); T.fill('Kopyalanan sayfa', 'liste değil'); T.click('Kaydet')");
    await until("/bulunamadı/.test(T.text('dialog .form-error'))");
    await js(`T.fill('Kopyalanan sayfa', ${str(copied)})`);
    assert.match(await js("T.text('dialog [role=status]')"), /^3 gün okundu: /);
    await js("T.click('Kaydet')");
    await dialogClosed();
    assert.deepEqual(await menu(), [['Tarhana çorba180', 'Pirinç pilavı280', 'Salata bar'], 'Toplam 460 kcal', days[0]]);
    await js("document.querySelector('[aria-label=\"Sonraki menü\"]').click()");
    assert.deepEqual(await menu(), [['29 EKİM CUMHURİYET BAYRAMI'], '', days[1]], 'menüsüz günler atlanır, tatil açıklaması olduğu gibi kalır');
    await js("document.querySelector('[aria-label=\"Sonraki menü\"]').click()");
    assert.deepEqual(await menu(), [['Mercimek çorba', 'Ayran80', 'Salata bar'], 'Toplam 80 kcal', days[2]]);
    assert.equal(await js("document.querySelector('[aria-label=\"Sonraki menü\"]').disabled"), true);
    await until('T.saved()');
    assert.doesNotMatch((await readDatabase()).db.prepare("SELECT value FROM settings WHERE key = 'meals'").get().value, /12345/, 'kopyalanan sayfanın geri kalanı saklanmaz');
    await js("[...document.querySelectorAll('.meal-nav button')].find((n) => n.textContent === 'Bugün').click()");
    assert.equal((await menu())[2], days[0]);
  });

  await test('yeni açılan sayfa baştan başlar, yenilenen sayfa kaldığı yerde durur', async () => {
    const top = "Math.round(document.querySelector('.home').scrollTop)";
    const openPage = async (index, title) => {
      await js(`document.querySelectorAll('.home-link')[${index}].click()`);
      await until(`T.text('.home h1') === ${str(title)}`);
    };
    // İki sayfa da kayacak kadar kısaltılır; stil etiketi CSP'ye takılır.
    await js("(() => { const sheet = new CSSStyleSheet(); sheet.replaceSync('.home { flex: none; height: 120px; }'); document.adoptedStyleSheets = [sheet]; })()");
    await openPage(2, 'Özet');
    await js("document.querySelector('.home').scrollTop = 90; WN.shell.refresh()");
    assert.equal(await js(top), 90);
    await openPage(0, 'Bugün');
    assert.deepEqual(await js(`[${top}, document.querySelector('.home').scrollHeight > 210]`), [0, true]);
  });

  await test('koyu tema yenilemeden sonra, sayfa çizilmeden önce uygulanır', async () => {
    await js("localStorage.setItem('worknote.theme', 'dark')");
    await page.goto(url);
    await until("T.text('.home h1') === 'Bugün'");
    assert.deepEqual(await js("[getComputedStyle(document.documentElement).colorScheme, [...document.querySelectorAll('head > script')].some((n) => n.textContent.includes('worknote.theme'))]"), ['dark', true]);
    await shot('13b-bugun-koyu');
    await js("localStorage.removeItem('worknote.theme'); WN.theme.apply()");
    assert.equal(await js('getComputedStyle(document.documentElement).colorScheme'), 'light');
  });

  await test('geciken iş Özet uyarısında çıkar ve işe götürür; aramada bulunur', async () => {
    await js("T.click('Özet')");
    await until("/1 işin son tarihi geçti/.test(T.text('.alerts'))");
    await js("T.click('Oturum hatası' + 'Alfa Portal')");
    await until("T.text('.task.highlight [data-control=title]') === 'Oturum hatası'");
    assert.match(await search('test ekibinden'), /İşler.*Yayın notları.*Alfa Portal · Bekliyor/);
    await js("T.set(document.getElementById('global-search'), '')");
  });

  await test('sık iş değişikliği yedekleri doldurmaz; silmeden önce her zaman yedek alınır', async () => {
    await addTask('Silinecek');
    const before = await js("T.names('Projeler', '.worknote', 'backups')");
    for (const expected of ['done', 'todo', 'done']) {
      await js(`${inTask('Silinecek', 'check')}.click()`);
      await until(`T.saved() && ${inTask('Silinecek', 'status')}.value === ${str(expected)}`);
    }
    assert.deepEqual(await js("T.names('Projeler', '.worknote', 'backups')"), before);
    await js(`${inTask('Silinecek', 'title')}.click(); T.click('İşi sil')`);
    await until("document.querySelectorAll('dialog[open]').length === 2");
    await js("T.click('İşi sil')");
    await dialogClosed();
    const after = await js("T.names('Projeler', '.worknote', 'backups')");
    assert.equal(after.at(-1) > before.at(-1), true, 'silmeden önce yeni yedek alınmalı');
    assert.equal((await storedTasks()).some((row) => row.title === 'Silinecek'), false);
  });

  await test('yalnızca işi olan proje boş sayılmaz; arşivdeki projenin işi Bugün\'e girmez', async () => {
    assert.deepEqual(await js(`(async () => {
      const db = await WN.Database.open(null);
      const repo = new WN.Repository(db);
      const id = repo.addProject('A', 'A');
      const before = repo.isEmpty(id);
      repo.saveTask({ ...WN.tasks.blank(id), title: 'a' });
      const open = repo.openTasks().length;
      const result = [before, repo.isEmpty(id), open];
      repo.updateProject(id, { ...repo.project(id), archived: true });
      result.push(repo.openTasks().length);
      repo.deleteProject(id);
      return [...result, db.value('SELECT COUNT(*) FROM tasks')];
    })()`), [true, false, 1, 0, 0]);
  });

  console.log('Günlük');
  // .git/logs/HEAD satırları: [ayırt edici harf, işlem, kaç gün önce]
  const gitLog = (rows) => rows.map(([mark, message, daysAgo = 0], index) =>
    `${(rows[index - 1]?.[0] ?? '0').repeat(40)} ${mark.repeat(40)} Ad Soyad <a@ornek.com> ${Math.floor(Date.now() / 1000) - daysAgo * 86400} +0300\t${message}\n`).join('');
  const putRepository = async (workspace, path, branch, rows) => {
    await js(`T.put(${str(workspace)}, ${str(`${path}.git/HEAD`)}, ${str(`ref: refs/heads/${branch}\n`)})`);
    await js(`T.put(${str(workspace)}, ${str(`${path}.git/logs/HEAD`)}, ${str(gitLog(rows))})`);
  };
  const journal = (offset = 0) => js(`(() => { const date = new Date(); date.setDate(date.getDate() + ${offset}); return [...document.querySelectorAll('[data-day="' + WN.dayKey(date) + '"] .journal-item')].map((n) => [n.dataset.kind, n.children[1].textContent]); })()`);
  const openJournal = async () => {
    await js("T.click('Günlük')");
    await until("T.text('.home h1') === 'Günlük'");
  };
  const addEntry = async (text, project) => {
    await js(`(() => { const form = document.querySelector('.journal-add'); const select = form.querySelector('select'); select.value = [...select.options].find((n) => n.text === ${str(project)}).value; T.set(form.querySelector('[type=text]'), ${str(text)}); form.requestSubmit(); })()`);
    await until(`T.saved() && [...document.querySelectorAll('[data-kind=entry]')].some((n) => n.children[1].textContent === ${str(text)})`);
  };
  const entryButton = (text) => `[...document.querySelectorAll('[data-kind=entry]')].find((n) => n.children[1].textContent === ${str(text)}).children[1]`;
  const reportText = async (label) => {
    await js(`T.click(${str(label)})`);
    await until("document.querySelector('dialog[open] .report')?.value");
    return js("document.querySelector('dialog[open] .report').value");
  };

  await test('kaynak klasörü seçilmeden hiçbir depo okunmaz, proje klasöründe olsa bile', async () => {
    await putRepository('Projeler', 'Alfa Portal/', 'main', [['1', 'commit (initial): Seçilmeden görünmemeli']]);
    await openProject('Alfa Portal', 'Özet');
    await until("/^Kaynak kod.*Seçilmedi/s.test(T.text('.source'))");
    await openJournal();
    await until("/yalnızca kaynak klasörü seçilen/.test(T.text('.journal-notice'))");
    assert.equal(await js("document.querySelectorAll('[data-kind=commit]').length"), 0);
    assert.equal((await journal()).some(([kind, title]) => kind === 'task' && title === 'Durum toplantısı'), true, 'biten iş kaynak klasöründen bağımsız görünür');
  });

  await test('seçilen kaynak klasöründeki depoların dalı ve commit\'leri görünür; seçim yenilemede kalır', async () => {
    await putRepository('Kaynak', 'api/', 'ozellik/rapor', [
      ['a', 'commit (initial): Dünkü iş <b>x</b>', 1], ['b', 'commit: Yanlış başlık'], ['c', 'commit (amend): Doğru başlık'], ['d', 'checkout: moving from main to ozellik/rapor'],
      ['e', 'commit: Aynı mesaj'], ['f', 'commit: Aynı mesaj'], ['1', 'pull: Fast-forward'], ['2', 'commit (merge): Merge branch'], ['3', 'rebase (pick): Doğru başlık'], ['4', 'commit: Son iş'],
    ]);
    await js("T.put('Kaynak', 'belgeler/okuma.txt', 'x')");
    await openProject('Alfa Portal', 'Özet');
    await until("T.button('Kaynak klasörü seç')");
    await js("window.pickName = 'Kaynak'; T.click('Kaynak klasörü seç')");
    await until("/Son iş/.test(T.text('.repositories'))");
    assert.deepEqual(await js("[...document.querySelectorAll('.repositories li')].map((n) => [n.querySelector('strong').textContent, n.querySelector('.repository').textContent, n.querySelector('.last-commit').textContent])"), [['ozellik/rapor', 'api', 'Son iş']]);
    await page.goto(url);
    await until("/Son iş/.test(T.text('.repositories'))", 'seçim tarayıcıda kalmalı');
    await openJournal();
    await until("document.querySelectorAll('[data-kind=commit]').length >= 3");
    assert.deepEqual((await journal()).filter(([kind]) => kind === 'commit').map(([, title]) => title), ['Doğru başlık', 'Aynı mesaj', 'Son iş']);
    assert.match(await js("[...document.querySelectorAll('[data-kind=commit]')].find((n) => /Aynı mesaj/.test(n.textContent)).textContent"), /api · 2 kez/);
    const { bytes } = await readDatabase();
    assert.equal(bytes.includes(Buffer.from('Son iş')), false, 'commit başlıkları çalışma alanına yazılmamalı');
  });

  await test('günlüğe kayıt eklenir, düzenlenir, silinir; ileri tarih reddedilir', async () => {
    await addEntry('Müşteri toplantısı <b>x</b>', 'Alfa Portal');
    assert.equal(await js("document.activeElement === document.querySelector('.journal-add [type=text]')"), true, 'art arda eklenebilsin diye odak kutuda kalmalı');
    assert.deepEqual(await js("(() => { const days = [...document.querySelectorAll('.week-day')]; const now = document.querySelector('.week-day.today'); return [days.length, /kayıt/.test(now.title), now.querySelector('.week-bar > span')?.getBoundingClientRect().height > 0, days.slice(days.indexOf(now) + 1).every((n) => n.disabled)]; })()"), [7, true, true, true], 'hafta şeridi yedi günü gösterir, gelecek günler kapalıdır');
    await js(`(() => { const form = document.querySelector('.journal-add'); T.set(form.querySelector('[type=text]'), 'ileri'); form.querySelector('[type=date]').value = ${str(await day(1))}; form.requestSubmit(); })()`);
    await until("/ileri tarihli/.test(T.text('#toasts'))");
    await js(`(() => { const form = document.querySelector('.journal-add'); T.set(form.querySelector('[type=text]'), ''); form.querySelector('[type=date]').value = ${str(await day(0))}; })()`);
    await js(`${entryButton('Müşteri toplantısı <b>x</b>')}.click(); T.fill('Kayıt', 'Müşteri toplantısı'); T.click('Kaydet')`);
    await dialogClosed();
    const entries = async () => (await readDatabase()).db.prepare('SELECT j.text, j.day, p.name FROM journal j JOIN projects p ON p.id = j.project_id ORDER BY j.created_at').all().map((row) => Object.values(row));
    assert.deepEqual(await entries(), [['Müşteri toplantısı', await day(0), 'Alfa Portal']]);
    await addEntry('Silinecek kayıt', 'Alfa Portal');
    await js(`${entryButton('Silinecek kayıt')}.click(); T.click('Kaydı sil')`);
    await until("document.querySelectorAll('dialog[open]').length === 2");
    await js("T.click('Kaydı sil')");
    await dialogClosed();
    assert.equal((await entries()).length, 1);
    await shot('14-gunluk');
  });

  await test('Ctrl+I günlüğe yazılmakta olan kaydı silmez', async () => {
    await js("T.set(document.querySelector('.journal-add [type=text]'), 'yarım kayıt')");
    await press('i');
    await js("T.fill('İş', 'Günlükten biten'); T.field('Durum').value = 'done'; T.click('İşi ekle')");
    await dialogClosed();
    assert.equal(await js("document.querySelector('.journal-add [type=text]').value"), 'yarım kayıt');
    assert.equal((await journal()).some(([kind, title]) => kind === 'task' && title === 'Günlükten biten'), true);
    await js("T.set(document.querySelector('.journal-add [type=text]'), '')");
  });

  await test('"Dün / bugün" ve haftalık rapor metni hazırlanır, seçime uyar ve kopyalanır', async () => {
    const standup = await reportText('Dün / bugün');
    assert.match(standup, /^Dün \([^)]+\)\nAlfa Portal:\n- Dünkü iş <b>x<\/b>\n\nBugün \(/);
    assert.match(standup, /- Müşteri toplantısı\n- Doğru başlık\n- Aynı mesaj\n- Son iş/);
    assert.match(standup, /\n\nBeklenen\n- Alfa Portal: Yayın notları \(Test ekibinden onay\)$/);
    await js("T.scope().querySelector('[type=checkbox]').click()");
    assert.equal(/Son iş/.test(await js("T.scope().querySelector('.report').value")), false);
    await js("T.scope().querySelector('[type=checkbox]').click(); T.set(T.scope().querySelector('.report'), 'elle düzeltildi'); T.click('Kopyala')");
    await dialogClosed();
    await until("window.copied === 'elle düzeltildi'");
    assert.match(await reportText('Haftalık rapor'), /^Haftalık rapor: .+\n\n(.+:\n(- .+\n)+\n)*Alfa Portal:\n(- .+\n)*- Müşteri toplantısı\n/);
    await js("T.click('Kapat')");
    await dialogClosed();
  });

  await test('izin gerektiren kaynak klasörü söylenir, izin verilince commit\'ler gelir', async () => {
    await js(`(() => {
      const { queryPermission } = FileSystemHandle.prototype;
      FileSystemHandle.prototype.queryPermission = async function (options) { return this.name === 'Kaynak' ? 'prompt' : queryPermission.call(this, options); };
      FileSystemHandle.prototype.requestPermission = async () => { FileSystemHandle.prototype.queryPermission = queryPermission; return 'granted'; };
      window.dispatchEvent(new Event('focus'));
    })()`);
    await until("/yeniden izin istiyor.*Alfa Portal/.test(T.text('.journal-notice')) && !document.querySelector('[data-kind=commit]')");
    await js("T.click('İzin ver')");
    await until("!T.text('.journal-notice') && document.querySelectorAll('[data-kind=commit]').length >= 3");
  });

  await test('günlük kaydı aramada bulunur ve kendi haftasında açılır', async () => {
    await js(`(() => { const form = document.querySelector('.journal-add'); form.querySelector('[type=date]').value = ${str(await day(-14))}; })()`);
    await addEntry('ŞARTNAME görüşmesi', 'Alfa Portal');
    await js("T.click('Bu hafta')");
    assert.equal(await js("[...document.querySelectorAll('[data-kind=entry]')].some((n) => /ŞARTNAME/.test(n.textContent))"), false);
    assert.match(await search('sartname gorus'), /Günlük.*ŞARTNAME görüşmesi.*Alfa Portal/);
    await js("document.querySelector('.search-panel .result').click()");
    await until("/ŞARTNAME/.test(T.text('.journal-item.highlight'))");
    await js("T.set(document.getElementById('global-search'), '')");
    await openJournal();
    assert.equal(await js("T.button('Bu hafta').disabled"), true, 'menüden açınca bu hafta gelmeli');
  });

  await test('push edilmemiş commit\'ler kartta ve Bugün\'de görünür, push edilince gider', async () => {
    const hash = (mark) => mark.repeat(40);
    const putCommit = async (mark, ...parents) => {
      const at = `${Math.floor(Date.now() / 1000)} +0300`;
      const body = `tree ${hash('0')}\n${parents.map((parent) => `parent ${hash(parent)}\n`).join('')}author A <a@ornek.com> ${at}\ncommitter A <a@ornek.com> ${at}\n\nBaşlık\n`;
      const bytes = deflateSync(Buffer.from(`commit ${Buffer.byteLength(body)}\0${body}`));
      await js(`T.put('Kaynak', ${str(`api/.git/objects/${mark}${mark}/${mark.repeat(38)}`)}, ${JSON.stringify([...bytes])})`);
    };
    const putRef = (name, mark) => js(`T.put('Kaynak', ${str(`api/.git/refs/${name}`)}, ${str(`${hash(mark)}\n`)})`);
    await openProject('Alfa Portal', 'Özet');
    await until("/Son iş/.test(T.text('.repositories'))");
    assert.equal(await js("!!document.querySelector('.unpushed')"), false, 'uzak depo tanımlı değilse uyarı çıkmaz');

    // a ← b (uzakta) ← c ← d: etkin dal; b ← e: gönderilmiş dalın yeni commit'i
    await putCommit('a');
    for (const [mark, parent] of [['b', 'a'], ['c', 'b'], ['d', 'c'], ['e', 'b']]) await putCommit(mark, parent);
    await putRef('heads/ozellik/rapor', 'd');
    await putRef('heads/duzeltme', 'e');
    await putRef('heads/silinmis', 'c');
    await putRef('remotes/origin/main', 'b');
    await js(`T.put('Kaynak', 'api/.git/config', ${str('[remote "origin"]\n\turl = x\n[branch "silinmis"]\n\tremote = origin\n\tmerge = refs/heads/silinmis\n')})`);
    await js("window.dispatchEvent(new Event('focus'))");
    await until("T.text('.unpushed') === '3 commit push edilmedi: ozellik/rapor, duzeltme'");
    await js("T.click('Bugün')");
    await until("T.text('.push-notice') === 'Push edilmemiş commit\\'ler: Alfa Portal (3)'");

    await putRef('remotes/origin/ozellik/rapor', 'c');
    await putRef('remotes/origin/duzeltme', 'e');
    await js("window.dispatchEvent(new Event('focus'))");
    await until("T.text('.push-notice') === 'Push edilmemiş commit\\'ler: Alfa Portal (1)'");
    await js("T.click('Alfa Portal (1)')");
    await until("T.text('.unpushed') === '1 commit push edilmedi'");
    await putRef('remotes/origin/ozellik/rapor', 'd');
    await js("window.dispatchEvent(new Event('focus'))");
    await until("document.querySelector('.repositories') && !document.querySelector('.unpushed')");
  });

  await test('iş penceresi numarası geçen commit\'leri gösterir, numara değişince liste de değişir', async () => {
    const commits = "[...document.querySelectorAll('.task-commits li > span')].map((n) => n.textContent)";
    await putRepository('Kaynak', 'is/', 'main', [
      ['7', 'commit (initial): Giriş düzeltildi (#1432)', 2], ['8', 'commit: #14320 başka iş', 1], ['9', 'commit: 1432: ekran denendi'],
    ]);
    await openProject('Alfa Portal', 'İşler');
    await js(`${inTask('Oturum hatası', 'title')}.click()`);
    await until(`JSON.stringify(${commits}) === ${str(str(['1432: ekran denendi', 'Giriş düzeltildi (#1432)']))}`);
    await js("T.fill('Talep no', '14320')");
    await until(`JSON.stringify(${commits}) === ${str(str(['#14320 başka iş']))}`);
    await js("T.fill('Talep no', '999')");
    await until("document.querySelector('.task-commits') === null || !T.visible(document.querySelector('.task-commits'))");
    await js("T.click('Vazgeç')");
    await dialogClosed();
    await js("T.root('Kaynak').then((dir) => dir.removeEntry('is', { recursive: true }))");
  });

  await test('kaynak klasörü yeni projede seçilir, Düzenle\'den kaldırılınca commit\'ler gider', async () => {
    await js("window.pickName = 'Kaynak'; T.click('Yeni proje'); T.fill('Proje adı', 'Gama'); T.click('Klasör seç')");
    await until("T.text('dialog[open] .source-name') === 'Kaynak'");
    await js("T.click('Projeyi oluştur')");
    await until("T.text('.project-head h1') === 'Gama' && /Son iş/.test(T.text('.repositories'))");
    for (const name of ['Gama', 'Alfa Portal']) {
      await openProject(name, 'Özet');
      await js("T.click('Düzenle')");
      await until("T.text('dialog[open] .source-name') === 'Kaynak'");
      await js("T.click('Kaldır'); T.click('Kaydet')");
      await dialogClosed();
      await until("/Seçilmedi/.test(T.text('.source'))");
    }
    await openJournal();
    await until("!document.querySelector('[data-kind=commit]')");
    await js("window.pickName = undefined");
  });

  await test('yalnızca günlük kaydı olan proje boş sayılmaz; arşivdeki projenin geçmişi günlükte kalır', async () => {
    assert.deepEqual(await js(`(async () => {
      const db = await WN.Database.open(null);
      const repo = new WN.Repository(db);
      const id = repo.addProject('A', 'A');
      const before = repo.isEmpty(id);
      repo.saveEntry({ project_id: id, day: '2026-12-01', text: 'a' });
      repo.updateProject(id, { ...repo.project(id), archived: true });
      const result = [before, repo.isEmpty(id), WN.journal.items(repo, [], '2026-12-01', '2026-12-02').length];
      repo.deleteProject(id);
      return [...result, db.value('SELECT COUNT(*) FROM journal')];
    })()`), [true, false, 1, 0]);
  });

  console.log('Ortamlar ve yayınlar');
  const environmentButton = (name, label) => `[...document.querySelectorAll('.environment')].find((n) => n.querySelector('h3').textContent === ${str(name)}).querySelector(${str(label === 'Yayın ekle' ? 'footer button' : 'header button')})`;
  const environments = () => js("[...document.querySelectorAll('.environment')].map((n) => [n.querySelector('h3').textContent, n.querySelector('.version')?.textContent ?? ''])");
  const addRelease = async (environment, version, offset, detail = '') => {
    await js(`${environmentButton(environment, 'Yayın ekle')}.click(); T.fill('Sürüm', ${str(version)}); T.field('Gün').value = ${str(await day(offset))}; T.fill('Neler değişti?', ${str(detail)}); T.click('Kaydet')`);
    await dialogClosed();
  };

  await test('ortam eklenir: adres, sunucu ve bilgi kaydı kartta durur; ad tekrarı ve geçersiz adres reddedilir', async () => {
    await openProject('Alfa Portal', 'Özet');
    await js("T.click('Ortam ekle'); T.fill('Ad', 'Canlı'); T.fill('Adres', 'olmaz adres'); T.click('Kaydet')");
    await until("/Geçerli bir web adresi/.test(T.scope().querySelector('.form-error')?.textContent)");
    await js("T.fill('Adres', 'portal.ornek.test/giris'); T.fill('Sunucu', 'APP01 <b>x</b>'); T.click('Kaydet')");
    await dialogClosed();
    await js("T.click('Ortam ekle'); T.fill('Ad', 'CANLI'); T.click('Kaydet')");
    await until("/aynı adda/.test(T.scope().querySelector('.form-error')?.textContent)");
    await js("T.fill('Ad', 'Test'); T.field('Sıra').value = '0'; [...T.scope().querySelectorAll('.pick-list label')].find((n) => /Portal yönetimi/.test(n.textContent)).querySelector('input').click(); T.click('Kaydet')");
    await dialogClosed();
    assert.deepEqual(await environments(), [['Test', ''], ['Canlı', '']]);
    assert.deepEqual(await js("[document.querySelector('.environment a').href, document.querySelector('.environment-server').textContent, document.querySelectorAll('.environments b').length]"), ['https://portal.ornek.test/giris', 'APP01 <b>x</b>', 0]);
    await js("T.click('Sunucuyu kopyala')");
    await until("window.copied === 'APP01 <b>x</b>'");
    await js("[...document.querySelectorAll('.environment-secrets button')].find((n) => n.textContent === 'Portal yönetimi').click()");
    await until("T.text('[role=tab][aria-selected=true]') === 'Bilgiler' && /Portal yönetimi/.test(T.text('.secret.highlight'))");
  });

  await test('bilgi kaydının penceresinden ortam seçilir: seçim satırda ve ortamın kartında görünür, kaldırılınca bağ silinir', async () => {
    const choose = async (names) => {
      await js("[...document.querySelectorAll('.secret')].find((n) => n.querySelector('strong').textContent === 'Portal yönetimi').querySelector('[title=Düzenle]').click()");
      await until("T.scope().querySelectorAll('.check-row input').length === 2");
      const before = await js("[...T.scope().querySelectorAll('.check-row label')].filter((n) => n.querySelector('input').checked).map((n) => n.textContent)");
      await js(`[...T.scope().querySelectorAll('.check-row label')].forEach((n) => { n.querySelector('input').checked = ${JSON.stringify(names)}.includes(n.textContent); }); T.click('Kaydet')`);
      await dialogClosed();
      return before;
    };
    const shown = () => js("[...document.querySelectorAll('.secret')].find((n) => n.querySelector('strong').textContent === 'Portal yönetimi').querySelector('.secret-environments')?.textContent ?? ''");
    assert.equal(await shown(), 'Test');
    assert.deepEqual(await choose(['Test', 'Canlı']), ['Test']);
    await until("T.text('.secret-environments') === 'Test, Canlı'");
    assert.deepEqual(await choose([]), ['Test', 'Canlı']);
    await until("!document.querySelector('.secret-environments')");
    assert.deepEqual(await choose(['Test']), []);
    await until("T.text('.secret-environments') === 'Test'");
    await openProject('Alfa Portal', 'Özet');
    assert.deepEqual(await js("[...document.querySelectorAll('.environment')].map((n) => n.querySelectorAll('.environment-secrets button').length)"), [1, 0]);
  });

  await test('yeni ortam bilgi kaydının penceresinden de eklenir; aynı adda ikinci ortam açılmaz', async () => {
    await openProject('Zeta');
    await js("T.click('Bilgiler')");
    await until("!!T.button('Yeni kayıt')");
    await js("T.click('Yeni kayıt'); T.fill('Başlık', 'Zeta paneli'); T.fill('Ortam', 'UAT'); T.click('Kaydet')");
    await dialogClosed();
    await until("T.text('.secret-environments') === 'UAT'");
    await js("T.click('Yeni kayıt'); T.fill('Başlık', 'Zeta veritabanı'); T.click('Yeni ortam ekle')");
    assert.equal(await js("document.activeElement === T.field('Yeni ortam')"), true);
    await js("T.fill('Yeni ortam', ' uat '); T.click('Kaydet')");
    await dialogClosed();
    await until("document.querySelectorAll('.secret-environments').length === 2");
    await openProject('Zeta', 'Özet');
    assert.deepEqual(await js("[...document.querySelectorAll('.environment')].map((n) => [n.querySelector('h3').textContent, n.querySelectorAll('.environment-secrets button').length])"), [['UAT', 2]]);
  });

  await test('bilgiler metne, ortama ve türe göre süzülür; filtreye uymayan kayıt kaydedilince filtre kalkar', async () => {
    const titles = () => js("[...document.querySelectorAll('.secret strong')].map((n) => n.textContent)");
    const options = (label) => js(`[...document.querySelector('[aria-label="${label}"]')?.options ?? []].map((n) => n.textContent)`);
    const pick = (label, text) => js(`(() => { const node = document.querySelector('[aria-label="${label}"]'); node.value = [...node.options].find((n) => n.textContent === ${str(text)}).value; node.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const type = (text) => js(`T.set(document.querySelector('[aria-label="Bilgileri süz"]'), ${str(text)})`);
    await openProject('Zeta', 'Bilgiler');
    await until("document.querySelectorAll('.secret').length === 2");
    assert.deepEqual([await options('Ortama göre süz'), await options('Türe göre süz')], [[], []], 'kayıtları ayırmayan seçim çizilmemeli');
    await js("T.click('Yeni kayıt'); T.fill('Başlık', 'Zeta sunucusu'); T.field('Tür').value = 'server'; T.fill('Kullanıcı adı', 'zeta_admin'); T.fill('Şifre', 'gizli-parola'); T.click('Kaydet')");
    await dialogClosed();
    await until("document.querySelectorAll('.secret').length === 3");
    assert.deepEqual(await options('Ortama göre süz'), ['Tüm ortamlar', 'UAT', 'Ortamı olmayanlar']);
    assert.deepEqual(await options('Türe göre süz'), ['Tüm türler', 'Web girişi', 'Sunucu']);

    await pick('Ortama göre süz', 'UAT');
    assert.deepEqual([await titles(), await js("T.text('.secrets-bar h2')")], [['Zeta paneli', 'Zeta veritabanı'], '2/3 kayıt']);
    await type('VERİTABANI');
    assert.deepEqual(await titles(), ['Zeta veritabanı']);
    await pick('Türe göre süz', 'Sunucu');
    assert.deepEqual([await titles(), await js("/Eşleşen kayıt yok/.test(document.querySelector('.secrets').innerText)")], [[], true]);
    await js("T.click('Filtreyi temizle')");
    assert.deepEqual([(await titles()).length, await js("T.text('.secrets-bar h2')"), await js("document.activeElement.getAttribute('aria-label')")], [3, '3 kayıt', 'Bilgileri süz']);
    await type('zeta_admin');
    assert.deepEqual(await titles(), ['Zeta sunucusu'], 'kasa açıkken kullanıcı adında da aranmalı');
    await type('gizli-parola');
    assert.deepEqual(await titles(), [], 'şifrede aranmamalı');

    await type('');
    await pick('Ortama göre süz', 'UAT');
    await openTab('Notlar');
    await openTab('Bilgiler');
    await until("T.text('.secrets-bar h2') === '2/3 kayıt'");
    await js("T.click('Yeni kayıt'); T.fill('Başlık', 'Zeta yedeği'); T.click('Kaydet')");
    await dialogClosed();
    await until("T.text('.secrets-bar h2') === '4 kayıt' && T.text('.secret.highlight strong') === 'Zeta yedeği'");
    for (const title of ['Zeta yedeği', 'Zeta sunucusu']) {
      await js(`[...document.querySelectorAll('.secret')].find((n) => n.querySelector('strong').textContent === ${str(title)}).querySelector('[title=Sil]').click(); T.click('Kaydı sil')`);
      await dialogClosed();
      await until(`![...document.querySelectorAll('.secret strong')].some((n) => n.textContent === ${str(title)})`);
    }
  });

  await test('kayıt penceresi türe göre değişir; türe özel alanlar şifreli saklanır, dolu alan tür değişince kaybolmaz', async () => {
    const pick = (kind) => js(`(() => { const node = T.field('Tür'); node.value = ${str(kind)}; node.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const labels = () => js("[...T.scope().querySelectorAll('fieldset label')].filter(T.visible).map((n) => n.textContent)");
    const row = "[...document.querySelectorAll('.secret')].find((n) => n.querySelector('strong').textContent === 'Zeta kuyruğu')";
    await openProject('Zeta', 'Bilgiler');
    await js("T.click('Yeni kayıt')");
    assert.deepEqual(await labels(), ['Kullanıcı adı', 'Şifre', 'Ek bilgi']);
    await pick('storage');
    assert.deepEqual(await labels(), ['Bucket', 'Yönetim paneli', 'Erişim anahtarı', 'Gizli anahtar', 'Ek bilgi']);
    await pick('redis');
    assert.deepEqual(await labels(), ['Veritabanı numarası', 'Kullanıcı adı', 'Şifre', 'Ek bilgi']);
    await pick('rabbitmq');
    assert.deepEqual(await labels(), ['Virtual host', 'Yönetim paneli', 'Kullanıcı adı', 'Şifre', 'Ek bilgi']);
    await js("T.fill('Başlık', 'Zeta kuyruğu'); T.fill('Sunucu ve port', 'rabbit01:5672'); T.fill('Virtual host', 'zeta-gizli-vhost'); T.fill('Yönetim paneli', 'http://rabbit01:15672/'); T.click('Kaydet')");
    await dialogClosed();
    await until(`!!${row} && T.saved()`);
    assert.deepEqual(await js(`[/RabbitMQ/.test(${row}.textContent), /Virtual host: zeta-gizli-vhost/.test(${row}.textContent), ${row}.querySelector('a').href]`), [true, true, 'http://rabbit01:15672/']);
    const { bytes } = await readDatabase();
    assert.equal(bytes.includes(Buffer.from('zeta-gizli-vhost')), false, 'türe özel alan düz metin yazılmamalı');

    await js(`${row}.querySelector('[title=Düzenle]').click()`);
    await until("!!document.querySelector('dialog[open]')");
    await pick('other');
    assert.deepEqual(await labels(), ['Virtual host', 'Yönetim paneli', 'Kullanıcı adı', 'Şifre', 'Ek bilgi'], 'dolu alan gizlenmemeli');
    await js("T.fill('Yönetim paneli', ''); T.click('Kaydet')");
    await dialogClosed();
    await until(`/Diğer/.test(${row}.textContent)`);
    assert.deepEqual(await js(`[/zeta-gizli-vhost/.test(${row}.textContent), !!${row}.querySelector('a')]`), [true, false]);
    await js(`${row}.querySelector('[title=Sil]').click(); T.click('Kaydı sil')`);
    await dialogClosed();
    await until(`!${row}`);
  });

  await test('ek alanlar eklenir, kaldırılır, sırası korunur, şifreli saklanır; ek bilgi metni ayrı durur', async () => {
    const row = "[...document.querySelectorAll('.secret')].find((n) => n.querySelector('strong').textContent === 'Zeta satırları')";
    const edit = async () => {
      await js(`${row}.querySelector('[title=Düzenle]').click()`);
      await until("!!document.querySelector('dialog[open]')");
    };
    const save = async () => {
      await js("T.click('Kaydet')");
      await dialogClosed();
      await until(`!!${row} && T.saved()`);
    };
    const key = '-----BEGIN-----\nzeta-gizli-anahtar\n-----END-----';
    await openProject('Zeta', 'Bilgiler');
    await js("T.click('Yeni kayıt'); T.fill('Başlık', 'Zeta satırları')");
    assert.deepEqual(await js('T.extras()'), []);
    await js(`T.extra(0, 'Port', '1433'); T.extra(1, 'Silinecek', 'x'); T.extra(2, 'Zeta gizli ad', ${str(key)}); T.extra(3, '', 'adsız değer'); T.extra(4, ' ', ' '); T.fill('Ek bilgi', 'serbest metin')`);
    await js("T.scope().querySelectorAll('.extra-row')[1].querySelector('button').click()");
    assert.equal(await js('document.activeElement.value'), 'Zeta gizli ad', 'odak sonraki satıra geçmeli');
    await save();
    const { bytes } = await readDatabase();
    for (const value of ['zeta-gizli-anahtar', 'Zeta gizli ad']) assert.equal(bytes.includes(Buffer.from(value)), false, `düz metin bulundu: ${value}`);

    await js(`[...${row}.querySelectorAll('.link')].find((n) => n.textContent === 'Ek bilgiyi göster').click()`);
    await until(`${row}.querySelectorAll('.secret-extra > div').length === 4`);
    assert.deepEqual(await js(`[...${row}.querySelectorAll('.secret-extra > div')].map((n) => [n.querySelector('dt').textContent, n.querySelector('code').textContent])`),
      [['Port', '1433'], ['Zeta gizli ad', key], ['Değer', 'adsız değer'], ['Ek bilgi', 'serbest metin']]);
    await edit();
    assert.deepEqual(await js('T.extras()'), [['Port', '1433'], ['Zeta gizli ad', key], ['', 'adsız değer']]);
    await js("for (const node of T.scope().querySelectorAll('.extra-row button')) node.click()");
    assert.equal(await js('document.activeElement.textContent'), 'Alan ekle');
    assert.equal(await js("T.field('Ek bilgi').value"), 'serbest metin');
    await js("T.fill('Ek bilgi', '')");
    await save();
    assert.equal(await js(`/Ek bilgiyi göster/.test(${row}.textContent)`), false);
    await js(`${row}.querySelector('[title=Sil]').click(); T.click('Kaydı sil')`);
    await dialogClosed();
    await until(`!${row}`);
  });

  await test('yayın eklenince ortamın sürümü değişir; ileri tarih reddedilir; geçmiş düzenlenir ve silinir', async () => {
    await openProject('Alfa Portal', 'Özet');
    await js(`${environmentButton('Canlı', 'Yayın ekle')}.click(); T.fill('Sürüm', '9.9'); T.field('Gün').value = ${str(await day(1))}; T.click('Kaydet')`);
    await until("/İleri tarihli/.test(T.scope().querySelector('.form-error')?.textContent)");
    await js("T.click('Vazgeç')");
    await dialogClosed();
    await addRelease('Canlı', '2.4.1', -1, 'Yetki hatası düzeltildi\nŞema güncellendi');
    await addRelease('Canlı', '2.3', -30);
    await addRelease('Test', '2.5', 0);
    assert.deepEqual(await environments(), [['Test', '2.5'], ['Canlı', '2.4.1']], 'sonradan girilen eski yayın, yayındaki sürümü değiştirmez');
    await js("T.click('Yayın geçmişi (3)'); T.click('2.3'); T.fill('Sürüm', '2.3.0'); T.click('Kaydet')");
    await until("document.querySelectorAll('dialog').length === 1 && T.saved()");
    assert.deepEqual(await js("[...document.querySelectorAll('.releases tbody tr')].map((n) => [n.children[1].textContent, n.children[2].textContent])"), [['Test', '2.5'], ['Canlı', '2.4.1'], ['Canlı', '2.3.0']]);
    await js("T.click('2.3.0'); T.click('Yayını sil')");
    await until("document.querySelectorAll('dialog').length === 3");
    await js("T.click('Yayını sil')");
    await until("document.querySelectorAll('dialog').length === 1 && T.saved() && document.querySelectorAll('.releases tbody tr').length === 2");
    await js("T.click('Kapat')");
    await dialogClosed();
    await shot('15-ortamlar');
  });

  await test('yayın notu önceki yayından beri biten işler ve commit\'lerden doldurulur', async () => {
    const picks = () => js("[...T.scope().querySelectorAll('.pick-list li')].map((n) => n.querySelector('strong').textContent)");
    const pick = (title) => js(`[...T.scope().querySelectorAll('.pick-list li')].find((n) => n.querySelector('strong').textContent === ${str(title)}).querySelector('input').click()`);
    const openPicker = async () => {
      await js("T.click('Yapılanlardan seç')");
      await until("document.querySelectorAll('dialog').length === 2");
    };
    await js(`${environmentButton('Canlı', 'Yayın ekle')}.click()`);
    await openPicker();
    assert.match(await js("T.scope().querySelector('.notice').textContent"), /Commit'leri de görmek için/);
    assert.equal((await picks()).includes('Son iş'), false);
    await js("T.scope().querySelector('header .icon-btn').click()");
    await js("T.click('Vazgeç')");
    await dialogClosed();

    await js("window.pickName = 'Kaynak'; T.click('Kaynak klasörü seç')");
    await until("/Son iş/.test(T.text('.repositories'))");
    await js(`${environmentButton('Canlı', 'Yayın ekle')}.click(); T.fill('Neler değişti?', 'Elle yazılan')`);
    await openPicker();
    assert.match(await js("T.scope().querySelector('.hint').textContent"), /^Canlı ortamında önceki yayın: 2\.4\.1, /);
    const listed = await picks();
    assert.equal(listed.filter((title) => title === 'Aynı mesaj').length, 1, 'aynı başlık bir kez listelenir');
    assert.ok(listed.includes('Durum toplantısı') && listed.indexOf('Durum toplantısı') < listed.indexOf('Son iş'), 'biten işler commit\'lerden önce gelir');
    await js("T.click('Seçilenleri ekle')");
    await until("/En az bir satır/.test(T.scope().querySelector('.form-error')?.textContent)");
    await pick('Son iş');
    await pick('Doğru başlık');
    await js("T.click('Seçilenleri ekle')");
    await until("document.querySelectorAll('dialog').length === 1");
    assert.equal(await js("T.field('Neler değişti?').value"), 'Elle yazılan\nSon iş\nDoğru başlık');
    await openPicker();
    assert.equal((await picks()).includes('Son iş'), false, 'notta olan yeniden önerilmez');
    await js("T.scope().querySelector('header .icon-btn').click()");
    await js("T.click('Vazgeç')");
    await dialogClosed();

    // Sonraki testler kaynak klasörü seçilmemiş projeyle başlar.
    await js("T.click('Düzenle')");
    await until("T.text('dialog[open] .source-name') === 'Kaynak'");
    await js("T.click('Kaldır'); T.click('Kaydet'); window.pickName = undefined");
    await dialogClosed();
    await until("/Seçilmedi/.test(T.text('.source'))");
  });

  await test('yayın günlükte, raporda ve aramada görünür', async () => {
    await openJournal();
    assert.deepEqual((await journal()).filter(([kind]) => kind === 'release'), [['release', '2.5 yayınlandı (Test)']]);
    assert.equal(await js("[...document.querySelectorAll('.journal-project')].find((n) => n.querySelector('[data-kind=release]')).querySelector('li').dataset.kind"), 'release', 'yayın, projenin o günkü ilk satırı olmalı');
    const standup = await reportText('Dün / bugün');
    assert.match(standup, /^Dün \([^)]+\)\nAlfa Portal:\n- 2\.4\.1 yayınlandı \(Canlı\): Yetki hatası düzeltildi\n {2}Şema güncellendi/);
    await js("T.click('Kapat')");
    await dialogClosed();
    assert.match(await search('sema guncellendi'), /Yayınlar.*2\.4\.1 · Canlı.*Alfa Portal/);
    await js("document.querySelector('.search-panel .result').click()");
    await until("/2\\.4\\.1 yayınlandı/.test(T.text('.journal-item.highlight'))");
    assert.match(await search('app01'), /Ortamlar.*Canlı.*Alfa Portal/);
    await js("[...document.querySelectorAll('.search-panel .result')].find((n) => /^Canlı/.test(n.textContent)).click()");
    await until("T.text('.environment.highlight h3') === 'Canlı'");
    await js("T.set(document.getElementById('global-search'), '')");
  });

  await test('ortam silinince yayın geçmişi ve bilgi kaydı kalır', async () => {
    await openProject('Alfa Portal', 'Özet');
    await js(`${environmentButton('Canlı', 'Düzenle')}.click(); T.click('Ortamı sil')`);
    await until("document.querySelectorAll('dialog').length === 2");
    await js("T.click('Ortamı sil')");
    await dialogClosed();
    assert.deepEqual(await environments(), [['Test', '2.5']]);
    await js("T.click('Yayın geçmişi (2)'); T.click('2.4.1')");
    assert.equal(await js("T.field('Ortam').selectedOptions[0].text"), 'Canlı (silinmiş ortam)');
    await js("T.click('Vazgeç')");
    await until("document.querySelectorAll('dialog').length === 1");
    await js("T.click('Kapat')");
    await dialogClosed();
    const { db } = await readDatabase();
    assert.deepEqual(Object.values(db.prepare("SELECT environment_id, environment_name FROM releases WHERE version = '2.4.1'").get()), [null, 'Canlı']);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM secrets WHERE title = 'Portal yönetimi'").get().n, 1);
  });

  await test('yalnızca ortamı olan proje boş sayılmaz; bilgi kaydı silinince ortamdaki bağı da kalkar', async () => {
    assert.deepEqual(await js(`(async () => {
      const db = await WN.Database.open(null);
      const repo = new WN.Repository(db);
      const id = repo.addProject('A', 'A');
      repo.saveSecret({ id: 's', projectId: id, title: 'Kayıt', kind: 'web', url: '', iv: new Uint8Array(1), payload: new Uint8Array(1), environments: [] });
      repo.saveEnvironment({ project_id: id, name: 'Test', url: '', server: '', secrets: ['s'] });
      const before = repo.environments(id)[0].secrets.length;
      repo.deleteSecret('s');
      const result = [before, repo.environments(id)[0].secrets.length, repo.isEmpty(id)];
      repo.deleteProject(id);
      return [...result, db.value('SELECT COUNT(*) FROM environments'), db.all('PRAGMA foreign_key_check').length];
    })()`), [1, 0, false, 0, 0]);
  });

  console.log('Komutlar, şablonlar ve VS Code');
  const snippets = () => js("[...document.querySelectorAll('.snippets .record')].map((n) => [n.querySelector('strong').textContent, n.querySelector('.code').textContent])");
  const noteBody = "document.querySelector('.note-body')";
  const setBody = (text) => js(`T.set(${noteBody}, ${str(text)})`);

  await test('komut ve SQL eklenir, kopyalanır, düzenlenir; boş metin reddedilir, HTML çalışmaz', async () => {
    await openProject('Alfa Portal', 'Özet');
    await js("T.click('Komut ekle'); T.click('Kaydet')");
    await until("/Komutu ya da sorguyu yazın/.test(T.scope().querySelector('.form-error')?.textContent)");
    await js("T.fill('Metin', '\\n  \\nSELECT *\\n  FROM Uyeler <b>x</b>\\n\\n'); T.field('Tür').value = 'sql'; T.click('Kaydet')");
    await dialogClosed();
    await js("T.click('Komut ekle'); T.fill('Ad', 'Çalıştır'); T.fill('Metin', 'dotnet run\\n'); T.click('Kaydet')");
    await dialogClosed();
    assert.deepEqual(await snippets(), [['Çalıştır', 'dotnet run'], ['SELECT *', 'SELECT * FROM Uyeler <b>x</b>']]);
    assert.equal(await js("document.querySelectorAll('.snippets b').length"), 0);
    await js("T.click('Kopyala: Çalıştır')");
    await until("window.copied === 'dotnet run'", 'sondaki satır sonu kopyalanmamalı');
    await js("[...document.querySelectorAll('.snippets .record')].at(-1).click(); T.fill('Ad', 'Üye listesi'); T.click('Kaydet')");
    await dialogClosed();
    await js("T.click('Kopyala: Üye listesi')");
    await until("window.copied === 'SELECT *\\n  FROM Uyeler <b>x</b>'");
    await shot('16-komutlar');
  });

  await test('komut aramadan doğrudan kopyalanır ve özetinde açılır; Genel\'de de eklenebilir, silinince gider', async () => {
    await openProject('Zeta');
    assert.match(await search('uyeler'), /Komutlar.*Üye listesi.*Alfa Portal/);
    await js("window.copied = null; document.querySelector('.search-panel .result').click()");
    await until("window.copied === 'SELECT *\\n  FROM Uyeler <b>x</b>'");
    assert.deepEqual(await js("[T.text('.project-head h1'), document.querySelector('.search-panel').hidden]"), ['Zeta', true], 'kopyalamak projeden çıkarmamalı');
    // Sonuçlar yenilenmeden basılan Enter önceki sorgunun komutunu kopyalamamalı
    await js("T.set(document.getElementById('global-search'), 'dotnet run'); document.getElementById('global-search').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))");
    await until("window.copied === 'dotnet run'");
    await new Promise((resolve) => { setTimeout(resolve, 250); });
    assert.equal(await js("document.querySelector('.search-panel').hidden"), true, 'bekleyen arama paneli yeniden açmamalı');
    await search('uyeler');
    await js("T.click('Projede aç: Üye listesi')");
    await until("T.text('.snippets .highlight strong') === 'Üye listesi'");
    await js("T.set(document.getElementById('global-search'), '')");
    await openProject('Genel', 'Özet');
    for (let i = 1; i <= 9; i += 1) {
      await js(`T.click('Komut ekle'); T.fill('Metin', 'komut ${i}'); T.click('Kaydet')`);
      await dialogClosed();
    }
    assert.equal((await snippets()).length, 8);
    await js("T.click('Tümünü göster (9)')");
    assert.equal((await snippets()).length, 9);
    await js("[...document.querySelectorAll('.snippets .record')].at(-1).click(); T.click('Komutu sil')");
    await until("document.querySelectorAll('dialog').length === 2");
    await js("T.click('Komutu sil')");
    await dialogClosed();
    assert.equal((await snippets()).length, 8);
  });

  await test('onay kutusu: satıra eklenir, Ctrl+Enter işaretler, Enter sürdürür; kayıtlı notta hemen kaydedilir', async () => {
    await openProject('Alfa Portal');
    const key = (name, ctrlKey = false) => js(`${noteBody}.dispatchEvent(new KeyboardEvent('keydown', { key: ${str(name)}, ctrlKey: ${ctrlKey}, bubbles: true, cancelable: true }))`);
    await js("T.click('Yeni not'); T.set(document.querySelector('.note-title-input'), 'Kontrol')");
    await setBody('- yedek al\n\n  haber ver');
    await js(`${noteBody}.focus(); ${noteBody}.select(); T.click('Onay kutusu')`);
    assert.equal(await js(`${noteBody}.value`), '☐ yedek al\n\n  ☐ haber ver');
    assert.equal(await js("T.text('.note-progress')"), '0/2');
    await js("T.click('Kaydet')");
    await until("T.saved() && T.text('.note-item[aria-current] strong') === 'Kontrol'");
    await js(`${noteBody}.setSelectionRange(4, 4)`);
    await key('Enter', true);
    await until("T.saved() && /· 1\\/2$/.test(T.text('.note-item[aria-current] small'))", 'işaretleme ayrıca Kaydet istememeli');
    assert.equal((await readDatabase()).db.prepare("SELECT body FROM notes WHERE title = 'Kontrol'").get().body, '☑ yedek al\n\n  ☐ haber ver');
    await js(`${noteBody}.setSelectionRange(99, 99)`);
    await key('Enter');
    assert.equal(await js(`${noteBody}.value`), '☑ yedek al\n\n  ☐ haber ver\n  ☐ ');
    await key('Enter');
    assert.equal(await js(`${noteBody}.value`), '☑ yedek al\n\n  ☐ haber ver\n', 'boş kutuda Enter listeyi bitirir');
    await js("T.click('Kaydet')");
    await until("T.saved() && T.button('Kaydet').disabled");
  });

  await test('kutuya tıklamak işaretler; yanındaki yazıya ve alttaki boşluğa tıklamak işaretlemez', async () => {
    // Konum, sayfadakiyle aynı biçimdeki ölçümden değil, satır yüksekliğinden hesaplanır.
    const click = (x, line) => js(`(() => {
      const area = ${noteBody}; const style = getComputedStyle(area); const box = area.getBoundingClientRect();
      const start = area.value.split('\\n').slice(0, ${line}).join('\\n').length + (${line} ? 1 : 0);
      area.setSelectionRange(start, start);
      area.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: box.left + parseFloat(style.paddingLeft) + ${x}, clientY: box.top + parseFloat(style.paddingTop) + parseFloat(style.lineHeight) * (${line} + .5) - area.scrollTop }));
      return area.value.split('\\n')[${line}][0];
    })()`);
    await setBody('☐ bir\n☐ iki');
    assert.deepEqual([await click(5, 0), await click(60, 1), await click(5, 1), await click(5, 1)], ['☑', '☐', '☑', '☐']);
    const below = await js(`(() => { const area = ${noteBody}; const box = area.getBoundingClientRect(); area.setSelectionRange(6, 6); area.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: box.left + 5, clientY: box.bottom - 4 })); return area.value; })()`);
    assert.equal(below, '☑ bir\n☐ iki');
    await js("T.click('Kaydet')");
    await until("T.saved() && T.button('Kaydet').disabled");
  });

  await test('hazır şablon tarihi ve kutularıyla açılır; dokunulmadan çıkılırsa kaydedilmez ve sorulmaz', async () => {
    const before = await js("document.querySelectorAll('.note-item').length");
    await js("T.click('Şablondan yeni not')");
    assert.equal(await js("document.querySelectorAll('dialog .record').length"), 3);
    await js("[...document.querySelectorAll('dialog .record')].find((n) => /^Yayın kontrolü/.test(n.textContent)).click()");
    assert.equal(await js("document.querySelector('.note-title-input').value === 'Yayın kontrolü ' + WN.formatLongDay(new Date())"), true);
    assert.deepEqual(await js("[T.text('.note-progress'), T.button('Kaydet').disabled, document.querySelectorAll('dialog[open]').length]"), ['0/7', false, 0]);
    await dialogClosed();
    await openProject('Alfa Portal');
    assert.equal(await js("document.querySelectorAll('.note-item').length"), before);
  });

  await test('not şablon olarak kaydedilir: işaretler boşalır; şablon her projede açılır, düzenlenir ve silinir', async () => {
    await js("[...document.querySelectorAll('.note-item')].find((n) => /Kontrol/.test(n.textContent)).click(); T.click('Şablon olarak kaydet')");
    assert.equal(await js("T.field('Metin').value"), '☐ bir\n☐ iki');
    await js("T.fill('Başlık', ''); T.click('Kaydet')");
    await until("/başlığını yazın/.test(T.scope().querySelector('.form-error')?.textContent)");
    await js("T.fill('Başlık', 'Nöbet <b>{proje}</b>'); T.fill('Metin', '{proje}: ☐ bak'); T.click('Kaydet')");
    await dialogClosed();
    await until("/Şablon kaydedildi/.test(T.text('#toasts'))");
    await openProject('Zeta');
    await js("T.click('Şablondan yeni not')");
    assert.equal(await js("document.querySelectorAll('dialog b').length"), 0);
    await js("[...document.querySelectorAll('dialog .record')].find((n) => /^Nöbet/.test(n.textContent)).click()");
    assert.deepEqual(await js(`[document.querySelector('.note-title-input').value, ${noteBody}.value]`), ['Nöbet <b>Zeta</b>', 'Zeta: ☐ bak']);
    await js("T.click('Kaydet')");
    await until("T.saved() && T.text('.note-item[aria-current] strong') === 'Nöbet <b>Zeta</b>'");
    await js("T.click('Şablondan yeni not'); T.click('Şablonu düzenle: Nöbet <b>Zeta</b>'); T.click('Şablonu sil')");
    await until("document.querySelectorAll('dialog').length === 3");
    await js("T.click('Şablonu sil')");
    await until("document.querySelectorAll('dialog').length === 1 && document.querySelectorAll('dialog .record').length === 3");
    await js("T.click('Kapat'); T.click('Notu sil'); T.scope().querySelector('[type=submit]').click()");
    await dialogClosed();
  });

  await test('VS Code bağlantısı yalnızca klasör seçilince çıkar; yol bir kez sorulur ve seçilen klasörle denetlenir', async () => {
    await openProject('Alfa Portal', 'Özet');
    await until("T.button('Kaynak klasörü seç')");
    assert.equal(await js("!!T.button(\"VS Code'da aç\")"), false);
    // Bağlantı gerçekten açılmaz; yalnızca adresi yakalanır.
    await js("window.editorLinks = []; document.addEventListener('click', (event) => { const link = event.target.closest?.('a[href^=vscode]'); if (link) { event.preventDefault(); window.editorLinks.push(link.getAttribute('href')); } }, true)");
    await js("window.pickName = 'Kaynak'; T.click('Kaynak klasörü seç')");
    await until("T.button(\"VS Code'da aç\")");
    await js("T.click(\"VS Code'da aç\")");
    for (const [path, error] of [['Kaynak', 'tam yolunu yazın'], ['C:\\Projeler\\Baska', 'klasörüyle bitmeli']]) {
      await js(`T.fill('Yol', ${str(path)}); T.click('Kaydet ve aç')`);
      await until(`(T.scope().querySelector('.form-error')?.textContent ?? '').includes(${str(error)})`);
    }
    await js(`T.fill('Yol', ${str('"C:/Projeler #1/Kaynak/"')}); T.click('Kaydet ve aç')`);
    await dialogClosed();
    assert.deepEqual(await js('window.editorLinks'), ['vscode://file/C:/Projeler%20%231/Kaynak/']);
    assert.deepEqual(await js("[...document.querySelectorAll('.source a')].map((n) => n.getAttribute('href'))"), ['vscode://file/C:/Projeler%20%231/Kaynak/', 'vscode://file/C:/Projeler%20%231/Kaynak/api/']);
    await js("T.click('Yolu kopyala')");
    await until(`window.copied === ${str('C:\\Projeler #1\\Kaynak')}`);
    await page.goto(url);
    await until("document.querySelectorAll('.source a').length === 2", 'yol tarayıcıda kalmalı');
    const { bytes } = await readDatabase();
    assert.equal(bytes.includes(Buffer.from('Projeler #1')), false, 'yol çalışma alanına yazılmamalı');
    await js("window.pickName = 'Projeler'; T.click('Klasörü değiştir')");
    await until("!document.querySelector('.source a') && !document.querySelector('.source-path') && T.button(\"VS Code'da aç\")", 'başka klasörde eski yol kullanılmamalı');
    await js("window.pickName = undefined; T.click('Düzenle')");
    await until("T.text('dialog[open] .source-name') === 'Projeler'");
    await js("T.click('Kaldır'); T.click('Kaydet')");
    await dialogClosed();
  });

  console.log('Logo');
  const chooseLogo = (file, input = 'workspace-logo') => js(`(async () => {
    const data = new DataTransfer();
    data.items.add(${file});
    const input = document.getElementById(${str(input)});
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
    await until("/görsel olarak açılamadı/.test(T.text('.notification.error'))");
    assert.equal(await js("document.querySelector('.logo-preview img').src"), before);
    await chooseLogo("new File(['<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\" width=\"10\" height=\"10\"><script>window.svg = 1; parent.svg = 1;</' + 'script><rect width=\"10\" height=\"10\"/></svg>'], 'logo.svg', { type: 'image/svg+xml' })");
    await until(`document.querySelector('.logo-preview img').src !== ${str(before)}`);
    await js("T.click('Kaydet')");
    await until("!document.querySelector('dialog[open]') && T.saved()");
    assert.deepEqual(await logoSize(), [144, 144]);
    assert.equal(await js('window.svg'), undefined);
  });

  await test('projeye logo eklenir; başlık, menü, Özet ve aramada görünür, kaldırılınca simgeye dönülür', async () => {
    const square = "await (async () => { const c = document.createElement('canvas'); c.width = 600; c.height = 600; c.getContext('2d').fillRect(0, 0, 600, 600); return new File([await new Promise((r) => c.toBlob(r))], 'proje.png', { type: 'image/png' }); })()";
    const logos = (selector) => js(`document.querySelectorAll(${str(selector)}).length`);
    await openProject('Alfa Portal', 'Özet');
    await js("T.click('Düzenle')");
    await chooseLogo(square, 'project-logo');
    await until("!!document.querySelector('dialog[open] .logo-preview img')");
    assert.equal(await logos('.project-head .logo-tile'), 0, 'Kaydet denmeden uygulanmamalı');
    await js("T.click('Kaydet')");
    await until("!document.querySelector('dialog[open]') && T.saved() && !!document.querySelector('.project-head .logo-tile img')");
    assert.deepEqual(await js("(() => { const image = document.querySelector('.project-head .logo-tile img'); return [image.naturalWidth, image.naturalHeight]; })()"), [144, 144]);
    assert.deepEqual([await logos('.project .logo-tile'), await logos('.project[aria-current] .logo-tile')], [1, 1], 'yalnızca o projenin simgesi değişir');
    const { db } = await readDatabase();
    assert.deepEqual(db.prepare("SELECT name FROM projects WHERE logo LIKE 'data:image/png;base64,%'").all().map((row) => row.name), ['Alfa Portal']);
    await search('alfa portal');
    assert.equal(await logos('.search-panel .logo-tile'), 1);
    await js("T.set(document.getElementById('global-search'), '')");
    await page.goto(url);
    await until("!!document.querySelector('.project-head .logo-tile img')");
    await js("T.click('Düzenle'); T.click('Logoyu kaldır'); T.click('Kaydet')");
    await until("!document.querySelector('dialog[open]') && T.saved() && !document.querySelector('.project-head .logo-tile')");
    assert.equal(await js("document.querySelector('.project[aria-current] use').getAttribute('href')"), '#i-folder');
  });

  console.log('Dil');
  const chooseEnglish = () => js("T.click('Ayarlar'); T.field('Dil (Language)').value = 'en'; T.click('Kaydet')");

  await test('dil Ayarlar\'dan değişir: kaydedilmemiş not sorulur, sayfa yerinde kalır, kayıtlar çevrilmez', async () => {
    await openTab('Notlar');
    await js("T.click('Yeni not'); T.set(document.querySelector('.note-title-input'), 'Dil notu')");
    assert.equal(await js("T.click('Ayarlar'), T.field('Dil (Language)').value"), 'tr');
    await js("T.click('Vazgeç')");
    await chooseEnglish();
    await until("!!T.button('Kaydet ve devam et')");
    await js("T.click('Vazgeç')");
    await until("!document.querySelector('dialog[open]')");
    assert.deepEqual(await js("[document.documentElement.lang, localStorage.getItem('worknote.language'), document.querySelector('.note-title-input').value]"), ['tr', null, 'Dil notu']);
    await chooseEnglish();
    await until("!!T.button('Kaydet ve devam et')");
    await js("T.click('Kaydet ve devam et')");
    await until("document.documentElement.lang === 'en' && T.text('.project-head h1') === 'Alfa Portal' && T.text('[role=tab][aria-selected=true]') === 'Notes' && /Dil notu/.test(T.text('.note-list'))");
    assert.deepEqual(await js("[...document.querySelectorAll('[role=tab]')].map((n) => n.textContent)"), ['Overview', 'Tasks', 'Notes', 'Credentials', 'Files']);
    assert.deepEqual(await js("[...document.querySelectorAll('.project-name')].slice(0, 2).map((n) => n.textContent)"), ['General', 'Alfa Portal']);
    await shot('17-ingilizce');
  });

  await test('İngilizcede tekil, çoğul, sayı ve tarih biçimi doğrudur; seçim yenilemede kalır', async () => {
    await page.goto(url);
    await until("T.text('[role=tab][aria-selected=true]') === 'Notes'");
    assert.deepEqual(await js("[1, 2, 1200].map((count) => WN.t('{count} not', { count }))"), ['1 note', '2 notes', '1,200 notes']);
    assert.equal(await js('WN.formatLongDay(new Date(2026, 0, 5))'), 'Monday, 5 January 2026');
    assert.match(await search('general'), /General/);
    await js("T.set(document.getElementById('global-search'), '')");
  });

  await test('açılış ekranında dil değişince o ekranda kalınır; yeni alanın şablonları seçili dilde gelir', async () => {
    await js("T.click('Switch workspace')");
    await until("T.text('.languages [aria-pressed=true]') === 'English'");
    await js("(async () => { await T.put('Language', 'Demo/a.txt', 'a'); window.pickName = 'Language'; T.click('Choose another folder'); })()");
    await until("T.text('h1') === 'New workspace'");
    assert.equal(await js("document.querySelectorAll('.languages').length"), 0, 'yazılan alanlar silinmesin diye kurulumda dil değişmez');
    await js("T.click('Create workspace')");
    await until("document.querySelectorAll('.project').length === 2");
    const { db } = await readDatabase('Language');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM templates WHERE title LIKE 'Meeting%'").get().n, 1);
    await js("T.click('Switch workspace')");
    await until("!!T.button('Türkçe')");
    await js("T.click('Türkçe')");
    await until("document.documentElement.lang === 'tr' && T.text('h1') === 'Çalışma alanını aç'");
    await js("[...document.querySelectorAll('.recent')].find((n) => n.querySelector('small').textContent.startsWith('Projeler ·')).click()");
    await until("T.text('.project-name') === 'Genel'");
    await openProject('Alfa Portal');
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
    await js("T.click('Bilgiler')");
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
    for (const width of [1024, 768, 480, 360]) {
      await page.call('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
      for (const [key, tab] of [['overview', 'Özet'], ['tasks', 'İşler'], ['notes', 'Notlar'], ['secrets', 'Bilgiler'], ['files', 'Dosyalar']]) {
        await js(`document.getElementById('tab-${key}').click()`);
        await until(`document.querySelector('[role=tab][aria-selected=true]').textContent === ${str(tab)}`);
        assert.deepEqual(await js("(() => { const tabs = document.querySelector('.tabs'); return [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight, tabs.scrollWidth - tabs.clientWidth].map((n) => Math.max(n, 0)); })()"), [0, 0, 0], `${tab}, ${width} px`);
      }
    }
    await js("WN.shell.open(null, 'journal')");
    await until("T.text('.home h1') === 'Günlük'");
    for (const width of [1024, 768, 480, 360]) {
      await page.call('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
      assert.deepEqual(await js("(() => { const home = document.querySelector('.home'); return [document.documentElement.scrollWidth - innerWidth, home.scrollWidth - home.clientWidth].map((n) => Math.max(n, 0)); })()"), [0, 0], `Günlük, ${width} px`);
    }
    await js("T.project('Alfa Portal')");
    await page.call('Emulation.clearDeviceMetricsOverride');
  });

  await test('dar pencerede not ve dosya listesi içerikle yer değiştirir, kaydedilmemiş nottan dönerken sorar', async () => {
    await page.call('Emulation.setDeviceMetricsOverride', { width: 480, height: 800, deviceScaleFactor: 1, mobile: false });
    const shown = (...selectors) => js(`${str(selectors)}.map((selector) => T.visible(document.querySelector(selector)))`);
    await openTab('Notlar');
    assert.deepEqual(await shown('.note-list', '.note-editor'), [true, false]);
    await js("document.querySelector('.note-item').click()");
    assert.deepEqual(await shown('.note-list', '.note-editor'), [false, true]);
    const body = await js("document.querySelector('.note-body').value");
    await js("T.set(document.querySelector('.note-body'), 'yarım'); T.click('Not listesine dön')");
    await until("!!T.button('Kaydet ve geç')");
    await js("T.click('Vazgeç')");
    assert.deepEqual(await shown('.note-list', '.note-editor'), [false, true]);
    await js(`T.set(document.querySelector('.note-body'), ${str(body)}); T.click('Not listesine dön')`);
    assert.deepEqual(await shown('.note-list', '.note-editor'), [true, false]);
    await openTab('Dosyalar');
    await until("!!document.querySelector('[data-path=\"okuma.txt\"]')");
    await js("document.querySelector('[data-path=\"okuma.txt\"]').click()");
    await until("T.visible(document.querySelector('.file-preview'))");
    assert.deepEqual(await shown('.file-browser'), [false]);
    await js("T.click('Dosya listesine dön')");
    assert.deepEqual(await shown('.file-browser', '.file-preview'), [true, false]);
    await page.call('Emulation.clearDeviceMetricsOverride');
  });

  await test('dar pencerede menü düğmeyle açılır, proje seçilince ve pencere genişleyince kapanır', async () => {
    const menu = () => js("(() => { const side = document.querySelector('.side'); return [side.matches(':popover-open'), T.visible(side), document.querySelector('.main').inert]; })()");
    const resize = (width) => page.call('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    const openMenu = async () => { await js("T.click('Menü')"); await until("document.querySelector('.main').inert"); };
    await resize(480);
    await until("!!T.button('Menü')");
    assert.deepEqual(await menu(), [false, false, false]);
    await openMenu();
    assert.deepEqual(await menu(), [true, true, true]);
    assert.equal(await js("document.activeElement.closest('.side') !== null"), true);
    await js("T.project('Zeta')");
    await until("T.text('.project-head h1') === 'Zeta'");
    assert.deepEqual(await menu(), [false, false, false]);
    await openMenu();
    await js("T.click('Yeni proje')");
    await until("!!document.querySelector('dialog[open]')");
    assert.deepEqual(await menu(), [false, false, false]);
    await js("T.click('Vazgeç')");
    await openMenu();
    await page.call('Emulation.clearDeviceMetricsOverride');
    await until("!document.querySelector('.side').hasAttribute('popover')");
    assert.deepEqual(await menu(), [false, true, false]);
    assert.equal(await js("!!T.button('Menü')"), false);
    await js("T.project('Alfa Portal')");
  });

  // Sıra burada değişir: önceki günlük ve rapor testleri ada göre sıraya dayanır.
  const order = () => js("[...document.querySelectorAll('.project-list .project-name')].map((n) => n.textContent)");
  const projectCenter = (name) => js(`(() => { const box = [...document.querySelectorAll('.project-list li')].find((n) => n.querySelector('.project-name').textContent === ${str(name)}).getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`);
  const dragProject = async (name, over, release = true) => {
    const [from, to] = [await projectCenter(name), await projectCenter(over)];
    await mouse('mousePressed', from);
    await mouse('mouseMoved', { x: from.x, y: from.y - 8 });
    await mouse('mouseMoved', to);
    if (release) await mouse('mouseReleased', to);
    return to;
  };
  const altArrow = (key) => js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${str(key)}, altKey: true, bubbles: true, cancelable: true }))`);

  await test('projeler menüde sürüklenerek sıralanır; Esc geri alır, Alt+ok taşır, proje açılmaz', async () => {
    const before = await order();
    const opened = await js("T.text('.project-head h1')");
    await dragProject(before.at(-1), before[0]);
    const moved = [before.at(-1), ...before.slice(0, -1)];
    assert.deepEqual(await order(), moved);
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    assert.equal(await js("T.text('.project-head h1')"), opened, 'bırakınca proje açılmamalı');
    const to = await dragProject(moved.at(-1), moved[0], false);
    assert.equal((await order())[0], moved.at(-1));
    await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await mouse('mouseReleased', to);
    assert.deepEqual(await order(), moved);
    await js("document.querySelector('.project-list .project').focus()");
    await altArrow('ArrowUp'); // zaten ilk sırada
    await altArrow('ArrowDown');
    const expected = [moved[1], moved[0], ...moved.slice(2)];
    assert.deepEqual(await order(), expected);
    assert.equal(await js("document.activeElement.querySelector('.project-name')?.textContent"), moved[0], 'taşınan proje odakta kalır');
    await until('T.saved()');
    const { db } = await readDatabase();
    assert.deepEqual(db.prepare("SELECT name FROM projects WHERE folder <> '' ORDER BY position").all().map((row) => row.name), expected);
    await page.goto(url);
    await until("document.querySelectorAll('.project-list .project').length > 1");
    assert.deepEqual(await order(), expected);
  });

  await test('kasa oturumu yeni sekmeye geçmez, çalışma alanından çıkınca biter', async () => {
    await js("T.click('Bilgiler')");
    await until("!!document.querySelector('.unlock-bar')");
    await unlock(NEXT_MASTER);
    await until("!!T.button('Kasa açık')");
    const other = await browser.newPage(url, HELPERS);
    await other.waitFor("!!T.button('Kasa kilitli')");
    assert.deepEqual(other.problems, []);
    assert.equal(await js("!!T.button('Kasa açık') && !!sessionStorage.getItem('worknote.vault.key')"), true);
    await js("T.click('Çalışma alanını değiştir')");
    await until("!!T.button('Başka klasör seç')");
    assert.equal(await js("Object.keys(sessionStorage).filter((key) => key.startsWith('worknote.vault')).length"), 0);
  });

  await test('sayfa beklenmeyen hata üretmedi', async () => {
    assert.deepEqual(page.problems, []);
  });

  await test('daha yeni sürüm açılınca eski sekme uyarır; kapatılan uyarı aynı sürüm için dönmez', async () => {
    const built = await js('WN.BUILT');
    assert.equal(await js("localStorage.getItem('worknote.newest')"), built);
    const next = new Date(Date.parse(built) + 60000).toISOString();
    const other = await browser.newPage(url, HELPERS);
    await other.waitFor("document.querySelector('h1')");
    assert.equal(await js("T.text('.notification.update')"), '');
    await other.evaluate(`localStorage.setItem('worknote.newest', ${str(next)})`); // storage olayı yalnızca öbür sekmelere gider
    await until("/^Bu sekmede eski sürüm açık/.test(T.text('.notification.update'))");
    await js("document.querySelector('.notification.update [aria-label=Kapat]').click()");
    assert.equal(await js("T.text('.notification.update')"), '');
    await other.goto(url);
    await other.waitFor("document.querySelector('h1')");
    assert.equal(await other.evaluate("T.text('.notification.update')"), '');
    await js("localStorage.removeItem('worknote.newest'); localStorage.removeItem('worknote.newest.ignored')");
    assert.deepEqual(other.problems, []);
  });

  await test('GitHub\'da bekleyen sürüm sayfada görünür; kapatılınca daha yenisine kadar dönmez', async () => {
    const hash = (mark, index) => `${mark}${index}`.repeat(20);
    const object = (id, type, body) => js(`T.put('WorkNote', ${str(`.git/objects/${id.slice(0, 2)}/${id.slice(2)}`)}, ${JSON.stringify([...deflateSync(Buffer.concat([Buffer.from(`${type} ${body.length}\0`), body]))])})`);
    const entry = (name, id) => Buffer.concat([Buffer.from(`${name}\0`), Buffer.from(id, 'hex')]);
    const page = `<meta name="worknote-build" content="${await js('WN.BUILT')}">`;
    // 1: yerel, 2: yeni sürüm, 3: yalnızca başka dosyası değişen commit, 4: daha yeni sürüm
    for (const [index, file] of [[1, 1], [2, 2], [3, 2], [4, 4]]) {
      await object(hash('d', index), 'tree', entry('100644 WorkNote.html', hash('e', file)));
      await object(hash('c', index), 'tree', entry('40000 dist', hash('d', index)));
      const who = `Ö <o@ornek.com> ${1780000000 + index * 60} +0300`;
      await object(hash('a', index), 'commit', Buffer.from(`tree ${hash('c', index)}\n${index > 1 ? `parent ${hash('a', index - 1)}\n` : ''}author ${who}\ncommitter ${who}\n\nDeğişiklik ${index}\n`));
    }
    const put = (path, data) => js(`T.put('WorkNote', ${str(path)}, ${str(data)})`);
    const point = async (local, remote) => {
      await put('.git/refs/heads/main', `${hash('a', local)}\n`);
      await put('.git/refs/remotes/origin/main', `${hash('a', remote)}\n`);
      await js('WN.update.look()');
      return js("T.text('.notification.update strong')");
    };
    await put('.git/HEAD', 'ref: refs/heads/main\n');
    await put('.git/config', '[remote "origin"]\n\turl = https://git.ornek.com/w.git\n[branch "main"]\n\tremote = origin\n\tmerge = refs/heads/main\n');
    await put('dist/WorkNote.html', page);
    await js("T.root('WorkNote').then((handle) => WN.homeFolder.set(handle))");
    assert.equal(await point(1, 1), '', 'güncel');
    assert.equal(await point(2, 3), '', 'sayfa değişmedi');
    assert.equal(await point(2, 1), '', 'yerel önde');
    assert.equal(await point(1, 3), 'Yeni sürüm var');
    assert.deepEqual(await js("[...document.querySelectorAll('.notification.update li')].map((node) => node.textContent)"), ['Değişiklik 3', 'Değişiklik 2']);
    await js("document.querySelector('.notification.update [aria-label=Kapat]').click()");
    assert.equal(await point(1, 3), '', 'kapatıldı');
    assert.equal(await point(1, 4), 'Yeni sürüm var', 'daha yenisi');
    await js('WN.homeFolder.clear()');
    assert.equal(await point(1, 4), '', 'uyarı kapalı');
    await js("localStorage.removeItem('worknote.incoming.ignored')");
  });

  // Düğmeye basılmaz: worknote: bağlantısı bu bilgisayardaki gerçek WorkNote.cmd'yi çalıştırabilir.
  await test('güncellemeden sonra yenilenen sayfa sonucu bir kez söyler', async () => {
    const other = await browser.newPage(url, HELPERS);
    for (const [before, message] of [['WN.BUILT', /^Sürüm değişmedi/], ["'2026-01-01T00:00:00.000Z'", /^WorkNote güncellendi/]]) {
      await other.evaluate(`sessionStorage.setItem('worknote.updating', ${before})`);
      await other.goto(url);
      await other.waitFor(`${message}.test(T.text('#toasts .notification:not(.update)'))`);
      assert.equal(await other.evaluate("sessionStorage.getItem('worknote.updating')"), null);
    }
    assert.deepEqual(other.problems, []);
  });

  await test('sayfa ağa bağlanamaz', async () => {
    assert.equal(await js(`fetch(${str(`${url}sizinti`)}).then(() => 'bağlandı', () => 'engellendi')`), 'engellendi');
  });

  await test('kasa oturumu yalnızca aynı kasada ve süresi dolmadan sürer', async () => {
    const result = await js(`(async () => {
      const resume = async (params, limit) => { const vault = new WN.Vault(); await vault.resume(params, limit); return vault; };
      const first = new WN.Vault();
      const params = await first.create('uzun-bir-parola');
      const sealed = await first.encrypt('kayit', { password: 'ş' });
      const same = await resume(params, 60000);
      const states = [(await same.decrypt('kayit', sealed)).password];
      first.touch(Date.now() - 61000);
      states.push((await resume(params, 60000)).unlocked, sessionStorage.getItem('worknote.vault.key'));
      const second = await first.create('baska-bir-parola');
      states.push((await resume(params, 60000)).unlocked, (await resume(second, 60000)).unlocked);
      await first.create('baska-bir-parola');
      states.push((await resume(null, 60000)).unlocked);
      return states;
    })()`);
    assert.deepEqual(result, ['ş', false, null, false, false, false]);
  });

  await test('file:// üzerinden açılır; SQLite, kasa ve kasa oturumu çalışır', async () => {
    const local = await browser.newPage(pathToFileURL(artifact).href);
    await local.waitFor("document.querySelector('h1')?.textContent === 'Proje klasörünüzü seçin'");
    assert.equal(await local.evaluate(`(async () => {
      const db = await WN.Database.open(null);
      const vault = new WN.Vault();
      await vault.create('uzun-bir-parola');
      const sealed = await vault.encrypt('kayit', { password: 'ş' });
      const moved = await vault.decrypt('baska-kayit', sealed).then(() => 'çözüldü', () => 'reddedildi');
      return [db.value('PRAGMA user_version'), db.value("SELECT fold('ŞIĞ')"), (await vault.decrypt('kayit', sealed)).password, moved].join('|');
    })()`), '12|sig|ş|reddedildi');
    await local.evaluate(`(async () => {
      const vault = new WN.Vault();
      const { wrappedKey } = await vault.create('uzun-bir-parola');
      sessionStorage.setItem('test', JSON.stringify([...wrappedKey]));
    })()`);
    await local.goto(pathToFileURL(artifact).href);
    assert.equal(await local.evaluate(`(async () => {
      const vault = new WN.Vault();
      await vault.resume({ wrappedKey: new Uint8Array(JSON.parse(sessionStorage.getItem('test'))) }, 60000);
      return vault.unlocked;
    })()`), true, 'yenilemeden sonra kasa açık kalmalı');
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
