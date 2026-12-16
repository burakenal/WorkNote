/* İşten üretilen adlar: talep numarası, dal adı ve commit başlığı. Biçimler Ayarlar > İşler'den gelir. */
(function (WN) {
  'use strict';

  const { t } = WN;

  const SLUG_LIMIT = 50; // dal adında işin adına düşen en çok harf; sözcük ortasından kesilmez
  const KEY = /^[A-Z][A-Z\d_]*-\d+$|^[A-Z]{2,}\d{4,}$/; // PORTAL-123 (Jira), INC0012345 (ServiceNow)
  const DIGITS = /^\d+$/;
  const NUMBER_FIELDS = /^(id|no|number|issue|ticket|workitem)$/i;

  const FIELDS = { number: String.raw`\{no\}`, title: String.raw`\{(?:başlık|baslik|title)\}` };

  /** Başlıkta numara sonda durur: # ile başlayan satırı git, mesaj düzenleyicide açılınca yorum sayıp siler. */
  const formats = { branch: `feature/{no}-${t('{başlık}')}`, commit: `${t('{başlık}')} (#{no})` };

  /** Talep linkindeki numara: ?id=1432 ya da yolun sayı veya anahtar olan son parçası. Yoksa ''. */
  function numberIn(link) {
    const address = WN.safeUrl(link);
    if (!address) return '';
    const { pathname, searchParams } = new URL(address);
    const field = [...searchParams].find(([name, value]) => KEY.test(value) || (NUMBER_FIELDS.test(name) && DIGITS.test(value)));
    return field?.[1] ?? pathname.split('/').findLast((part) => KEY.test(part) || DIGITS.test(part)) ?? '';
  }

  /** İşin talep numarası: elle yazılan, yoksa linktekinden. */
  const numberOf = ({ ticket, url }) => ticket || numberIn(url);

  /** Ekranda görünen numara: "#1432", "PORTAL-123". */
  const label = (number) => (DIGITS.test(number) ? `#${number}` : number);

  /** Adın başına numara da yazıldıysa ("#1432 Giriş hatası") iki kez geçmesin. */
  function titleOf({ title }, number) {
    const text = title.replace(/\s+/g, ' ').trim();
    const start = number && /^[#([]*/.exec(text)[0].length;
    if (!number || !text.startsWith(number, start)) return text;
    const rest = text.slice(start + number.length);
    return /^[\p{L}\d]/u.test(rest) ? text : rest.replace(/^[\s)\].:–-]+/, '');
  }

  /** "Giriş ekranı açılmıyor!" → "giris-ekrani-acilmiyor" */
  function slug(text) {
    const words = WN.fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    let result = '';
    for (const word of words) {
      if (result && result.length + word.length >= SLUG_LIMIT) break;
      result += (result && '-') + word;
    }
    return result.slice(0, SLUG_LIMIT);
  }

  /** Değeri olmayan alanı ayracı ve ayraç işaretleriyle kaldırır: "{başlık} (#{no})" → "{başlık}", "feature/{no}-{başlık}" → "feature/{başlık}". */
  function drop(format, field) {
    const pattern = new RegExp(String.raw`([-_.:,\s]*)[([]*(?:\w*#)?${field}[)\]]*([-_.:,\s]*)`, 'gi');
    return format.replace(pattern, (whole, before, after, offset) => {
      const atEdge = [format[offset - 1], format[offset + whole.length]].some((next) => next === undefined || next === '/');
      return atEdge ? '' : after || before;
    });
  }

  function fill(format, values) {
    let text = values.number && !DIGITS.test(values.number) ? format.replace(/#(?=\{no\})/gi, '') : format; // "#PORTAL-123" yazılmaz
    for (const [name, field] of Object.entries(FIELDS)) {
      text = values[name] ? text.replace(new RegExp(field, 'gi'), () => values[name]) : drop(text, field);
    }
    return text;
  }

  /** Git'in kabul etmediği ya da komut satırında tırnak isteyen işaretler dal adına girmez. */
  function branch(format, task) {
    const number = numberOf(task);
    return fill(format, { number, title: slug(titleOf(task, number)) })
      .replace(/[^\p{L}\p{N}/._#-]+/gu, '-')
      .split('/').map((part) => part.replace(/\.{2,}/g, '.').replace(/^[-.#]+|(?:\.lock|[-.])+$/g, '')).filter(Boolean)
      .join('/');
  }

  function commit(format, task) {
    const number = numberOf(task);
    return fill(format, { number, title: titleOf(task, number) }).trim();
  }

  /** Commit başlığında numara geçiyor mu: "#1432", "AB#1432", "portal-12: …". # olmadan yazılan kısa sayı numara sayılmaz: "5 hata düzeltildi". */
  function mentions(text, number) {
    const short = DIGITS.test(number) && number.length < 3;
    const start = short ? '#' : String.raw`(?:#|(?<![\p{L}\d]|\d[.,]))`;
    const escaped = number.replace(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`);
    return new RegExp(String.raw`${start}${escaped}(?![\p{L}\d]|[.,]\d)`, 'iu').test(text);
  }

  const isFormat = (text) => Object.values(FIELDS).some((field) => new RegExp(field, 'i').test(text));

  WN.naming = { formats, numberIn, numberOf, label, branch, commit, mentions, isFormat };
})(window.WN);
