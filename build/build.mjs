// src/ ve kütüphaneleri tek bir dağıtım dosyasında birleştirir: dist/WorkNote.html
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ICONS } from './icons.mjs';
import { checkTexts } from './texts.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path, encoding = 'utf8') => readFileSync(join(root, path), encoding);
// Tarayıcı, HTML'deki CRLF'yi LF'ye çevirip özet alır; CSP özetleri tutsun diye önce biz çeviririz.
const text = (path) => read(path).replace(/\r\n?/g, '\n');
const sha256 = (content) => `'sha256-${createHash('sha256').update(content, 'utf8').digest('base64')}'`;

const { version } = JSON.parse(read('package.json'));

const LIBRARIES = ['node_modules/jquery/dist/jquery.min.js', 'node_modules/sql.js/dist/sql-wasm.js'];
const SOURCES = [
  'lang/en', 'core/i18n', 'core/util', 'core/naming', 'core/vault', 'core/files', 'core/database', 'core/repository', 'core/gitobjects', 'core/git', 'core/workspace', 'core/handles', 'core/journal', 'core/meals',
  'ui/dom', 'ui/visual', 'ui/logo', 'ui/start', 'ui/shell', 'ui/home', 'ui/tasks', 'ui/meals', 'ui/today', 'ui/journal', 'ui/source', 'ui/environments', 'ui/snippets', 'ui/overview', 'ui/checklist', 'ui/templates', 'ui/notes', 'ui/secrets', 'ui/files', 'ui/search', 'ui/settings', 'ui/update',
  'app',
].map((name) => `src/js/${name}.js`);

checkTexts(
  ['src/js/theme.js', ...SOURCES].filter((name) => !/(lang\/|core\/i18n)/.test(name)).map((name) => ({ name, code: text(name) })),
  text('src/js/lang/en.js'));

const theme = text('src/js/theme.js');
const scripts = [
  ...LIBRARIES.map(text),
  SOURCES.map(text).join('\n').replace('__VERSION__', version),
];
for (const script of [theme, ...scripts]) {
  if (/<\/script|<!--/i.test(script)) throw new Error('Betik, HTML içine gömülemeyecek bir dizi içeriyor.');
}

// Bootstrap ayrı bir katmanda durur: app.css'teki her kural, seçici ağırlığına bakılmadan onun önüne geçer.
const bootstrap = text('node_modules/bootstrap/dist/css/bootstrap.min.css')
  .replace(/^@charset [^;]+;/, '').replace(/\/\*# sourceMappingURL=.*?\*\//, '');

// Yazı tipi dosyanın içine gömülür; Türkçe harfler latin-ext alt kümesindedir.
const FONT = 'node_modules/@fontsource-variable/figtree';
const fonts = text(`${FONT}/index.css`).replace(/url\(\.\/(files\/[^)]+)\)/g, (_, path) =>
  `url(data:font/woff2;base64,${read(`${FONT}/${path}`, 'base64')})`);

const css = `${fonts}\n@layer bootstrap {${bootstrap}}\n${text('src/css/app.css')}`;
if (/<\/style/i.test(css)) throw new Error('Stil, HTML içine gömülemeyecek bir dizi içeriyor.');

const symbols = Object.entries(ICONS).map(([name, source]) => {
  const svg = text(`node_modules/lucide-static/icons/${source}.svg`);
  const shapes = svg.slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.lastIndexOf('</svg>')).replace(/\n\s*/g, '');
  return `  <symbol id="i-${name}" viewBox="0 0 24 24">${shapes}</symbol>`;
}).join('\n');

// Büyük çizimler; renkleri app.css'teki sınıflardan gelir, koyu temada da uyar.
const art = readdirSync(join(root, 'src/art')).filter((name) => name.endsWith('.svg')).map((name) => {
  const drawing = text(`src/art/${name}`);
  const [, viewBox] = /viewBox="([^"]+)"/.exec(drawing);
  const shapes = drawing.slice(drawing.indexOf('>') + 1, drawing.lastIndexOf('</svg>')).replace(/\n\s*/g, '');
  return `  <symbol id="art-${name.slice(0, -4)}" viewBox="${viewBox}">${shapes}</symbol>`;
}).join('\n');

// Sayfa hiçbir adrese bağlanamaz (connect-src 'none') ve yalnızca aşağıda özeti verilen betikleri çalıştırır.
const csp = [
  "default-src 'none'",
  `script-src ${[theme, ...scripts].map(sha256).join(' ')} 'wasm-unsafe-eval'`,
  `style-src ${sha256(css)}`,
  'img-src data: blob:',
  'font-src data:',
  'frame-src blob:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

const parts = {
  CSP: csp,
  CSS: css,
  THEME: theme,
  ICONS: `${symbols}\n${art}`,
  WASM: read('node_modules/sql.js/dist/sql-wasm.wasm', 'base64'),
  LICENSES: ['jquery/LICENSE.txt', 'sql.js/LICENSE', 'bootstrap/LICENSE', 'lucide-static/LICENSE', '@fontsource-variable/figtree/LICENSE'].map((path) => `${path}\n\n${text(`node_modules/${path}`)}`).join('\n\n'),
  SCRIPTS: scripts.map((script) => `<script>${script}</script>`).join('\n'),
};
const template = text('src/index.template.html');
const render = (built) => template.replace(/\{\{(\w+)\}\}/g, (_, key) => ({ ...parts, BUILT: built })[key]);

// Sayfa, derleme zamanına bakıp eski sürümü tanır. İçerik aynıysa önceki zaman kalır: yalnızca yeniden derlemek dosyayı
// değiştirseydi git onu yerel değişiklik sayar, sonraki pull dururdu.
const OUTPUT = 'dist/WorkNote.html';
const previous = existsSync(join(root, OUTPUT)) ? text(OUTPUT) : '';
const [, before] = /<meta name="worknote-build" content="([^"]+)">/.exec(previous) ?? [];
const html = before && render(before) === previous ? previous : render(new Date().toISOString());

mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, OUTPUT), html);
console.log(`dist/WorkNote.html  v${version}  ${(html.length / 1024 / 1024).toFixed(2)} MB`);
