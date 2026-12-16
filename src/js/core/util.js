/* Ortak yardımcılar: metin katlama (Türkçe uyumlu arama), tarih/boyut biçimleme, hata türleri. */
(function (WN) {
  'use strict';

  const { t, locale } = WN;

  WN.VERSION = '__VERSION__';
  /** Derleme zamanı (ISO). Sürüm numarası her değişiklikte artmadığı için sürümleri bu ayırır. */
  WN.BUILT = document.querySelector('meta[name="worknote-build"]').content;

  /** Kullanıcıya olduğu gibi gösterilebilecek, beklenen hata. */
  class UserError extends Error {}
  /** Veritabanı dosyası bizden sonra başka bir yerde değişmiş. */
  class ConflictError extends Error {}
  /** Ana parola yanlış. */
  class WrongPasswordError extends Error {}

  /** "ŞİFRE", "şifre" ve "sifre" aynı sonuca iner. */
  function fold(value) {
    return String(value ?? '')
      .replace(/[İIı]/g, 'i')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
  }

  function terms(query) {
    return fold(query).split(/\s+/).filter(Boolean);
  }

  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : dateTime.format(date);
  }

  function formatTime(value) {
    return time.format(new Date(value));
  }

  const longDay = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
  const shortDay = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const shortDayYear = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const relativeDay = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' });
  const shortWeekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const dayName = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', weekday: 'long' });
  const dayRange = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' });
  const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const daysBetween = (from, to) => Math.round((startOfDay(to) - startOfDay(from)) / 86400000);
  const capital = (text) => `${text[0].toLocaleUpperCase(locale)}${text.slice(1)}`;

  const formatLongDay = (value) => longDay.format(new Date(value));
  const formatDay = (value) => shortDay.format(new Date(value));
  /** "15 Aralık Salı" */
  const formatDayName = (date) => dayName.format(date);
  /** "Sal" */
  const formatWeekday = (date) => shortWeekday.format(date);
  /** "14–20 Aralık 2026" */
  const formatDayRange = (from, to) => dayRange.formatRange(from, to).replaceAll('\u2009', ' '); // ince boşluk, kopyalanan metinde sorun çıkarır

  /** Haftanın pazartesisi, gün başı. */
  function weekStart(date) {
    const day = startOfDay(date);
    day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
    return day;
  }

  /** Kök klasörün kaydına (folder: '') adını WorkNote verir; kullanıcı değiştirmediyse o anki dilde görünür. */
  const GENERAL = ['Genel', 'General'];
  const projectName = (name, folder) => (folder === '' && GENERAL.includes(name) ? t('Genel') : name);

  /** Kısa gün: "Bugün", "Dün", "3 gün önce", "12 Kas", "12 Kas 2025". */
  function formatPastDay(date, now = new Date()) {
    const days = daysBetween(now, date);
    if (days > 0 || days < -6) return (date.getFullYear() === now.getFullYear() ? shortDay : shortDayYear).format(date);
    return capital(relativeDay.format(days, 'day'));
  }

  /** Listelerde kısa tarih: formatPastDay gibi, bugünse saatiyle ("Bugün 13:22"). */
  function formatRelative(value, now = new Date()) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${formatPastDay(date, now)}${daysBetween(now, date) === 0 ? ` ${time.format(date)}` : ''}`;
  }

  /** Yerel gün: "2026-12-15". Son tarihler böyle saklanır; ISO zamanı saat dilimi yüzünden günü kaydırırdı. */
  function dayKey(date = new Date()) {
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  const fromDayKey = (day) => new Date(`${day}T00:00`);

  /** Son tarih: "3 gün gecikti", "Bugün", "Yarın", "Cuma", "24 Ara". */
  function formatDue(day, now = new Date()) {
    const date = fromDayKey(day);
    const days = daysBetween(now, date);
    if (days < 0) return t('{count} gün gecikti', { count: -days });
    if (days < 2) return capital(relativeDay.format(days, 'day'));
    if (days < 7) return weekday.format(date);
    return (date.getFullYear() === now.getFullYear() ? shortDay : shortDayYear).format(date);
  }

  function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB'];
    let size = bytes;
    let unit = -1;
    do { size /= 1024; unit += 1; } while (size >= 1024 && unit < units.length - 1);
    return `${size.toLocaleString(locale, { maximumFractionDigits: 1 })} ${units[unit]}`;
  }

  /** Yedek adlarında kullanılan, sıralanabilir yerel zaman damgası: 20260131-142530123 */
  function stamp(date = new Date()) {
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-` +
      `${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}${p(date.getMilliseconds(), 3)}`;
  }

  function extension(name) {
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  }

  function debounce(fn, wait) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };
  }

  /** Yalnızca http/https adresleri bağlantıya dönüşür; "javascript:" gibi şemalar asla. */
  function safeUrl(value) {
    try {
      const url = new URL(value);
      // Chromium, sunucu adındaki boşluğu hata saymaz, %20'ye çevirir: "olmaz adres" adres değildir.
      return ['http:', 'https:'].includes(url.protocol) && !url.host.includes('%') ? url.href : null;
    } catch {
      return null;
    }
  }

  /** Elle yazılan adres: şeması yoksa https sayılır. Geçersizse null. */
  function typedUrl(value) {
    const typed = value.trim();
    return safeUrl(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
  }

  /** Listelerde kısa adres: "portal.ornek.com/yonetim". */
  function shortUrl(value) {
    const url = new URL(value);
    return `${url.host}${url.pathname}`.replace(/\/$/, '');
  }

  /** Metindeki web adresleri; başlık, adresin aynı satırda önünde duran yazıdır ("Test ortamı: https://…"). */
  function findUrls(text) {
    return text.split(/\r?\n/).flatMap((line) => {
      let end = 0;
      return [...line.matchAll(/https?:\/\/[^\s<>"'`]+/gi)].map((match) => {
        const title = line.slice(end, match.index).replace(/^[\s\-*•>,;]+/, '').replace(/[\s:=\-–>([]+$/, '').slice(0, 80);
        end = match.index + match[0].length;
        return { title, url: safeUrl(match[0].replace(/[.,;:!?)\]}]+$/, '')) };
      }).filter(({ url }) => url);
    });
  }

  function errorText(error) {
    if (error instanceof UserError) return error.message;
    switch (error?.name) {
      case 'NotAllowedError': return t('Tarayıcı bu klasöre erişime izin vermedi.');
      case 'NotFoundError': return t('Dosya veya klasör bulunamadı. Taşınmış ya da silinmiş olabilir.');
      case 'NoModificationAllowedError': return t('Dosya başka bir program tarafından kullanılıyor.');
      case 'QuotaExceededError': return t('Diskte yeterli yer yok.');
      default: return error?.message || t('Beklenmeyen bir hata oluştu.');
    }
  }

  Object.assign(WN, {
    UserError, ConflictError, WrongPasswordError,
    fold, terms, projectName, formatDate, formatTime, formatLongDay, formatDay, formatDayName, formatWeekday, formatDayRange, formatPastDay, formatRelative, startOfDay, weekStart, dayKey, fromDayKey, formatDue, formatSize, stamp, extension, debounce, safeUrl, typedUrl, shortUrl, findUrls, errorText,
  });
})(window.WN);
