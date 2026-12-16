// Arayüz metinlerini denetler: koddaki her t('…') metninin İngilizcesi olmalı, sözlükte kullanılmayan metin kalmamalı.
// Çevirisi unutulan metin ekranda Türkçe kalır ve fark edilmez; derleme bu yüzden durur.
const CALL = /(?<!\\)\bt\(\s*(?:('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")|)/g;
const TEMPLATE_FIELDS = { tarih: 'date', proje: 'project', başlık: 'title' }; // kullanıcının yazdığı kalıpların alanları da çevrilir

/** Metindeki {…} alanları. */
const fields = (text) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort();

/** sources: [{ name, code }]; dictionary: lang/en.js dosyasının metni. Sorun varsa hepsini tek hatada bildirir. */
export function checkTexts(sources, dictionary) {
  const window = {};
  new Function('window', dictionary)(window);
  const { english } = window.WN;
  const problems = [];
  const used = new Set();

  for (const { name, code } of sources) {
    for (const [, literal] of code.matchAll(CALL)) {
      if (!literal) { problems.push(`${name}: t() yalnızca tırnak içinde düz metinle çağrılır`); continue; }
      const text = new Function(`return ${literal}`)();
      used.add(text);
      if (!Object.hasOwn(english, text)) problems.push(`${name}: İngilizcesi yok: ${text}`);
    }
  }
  for (const [text, translation] of Object.entries(english)) {
    if (!used.has(text)) problems.push(`lang/en: kullanılmıyor: ${text}`);
    const expected = fields(text.replace(/\{(tarih|proje|başlık)\}/g, (_, field) => `{${TEMPLATE_FIELDS[field]}}`)).join();
    for (const form of [translation].flat()) {
      if (fields(form).join() !== expected) problems.push(`lang/en: {…} alanları farklı: ${text}`);
    }
  }
  const keys = [...dictionary.matchAll(/^ {2}('(?:[^'\\]|\\.)*'):/gm)].map(([, key]) => key);
  for (const key of new Set(keys.filter((key, index) => keys.indexOf(key) !== index))) problems.push(`lang/en: iki kez yazılmış: ${key}`);

  if (problems.length) throw new Error(`Arayüz metinleri eksik ya da hatalı:\n  ${problems.join('\n  ')}`);
}
