/* Ortak yardımcılar: metin katlama (Türkçe uyumlu arama), tarih/boyut biçimleme, hata türleri. */
window.WN = window.WN || {};
(function (WN) {
  'use strict';

  WN.VERSION = '__VERSION__';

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

  const dateTime = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
  const time = new Intl.DateTimeFormat('tr-TR', { timeStyle: 'short' });

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : dateTime.format(date);
  }

  function formatTime(value) {
    return time.format(new Date(value));
  }

  const longDay = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
  const shortDay = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });
  const shortDayYear = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
  const relativeDay = new Intl.RelativeTimeFormat('tr-TR', { numeric: 'auto' });
  const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

  const formatLongDay = (value) => longDay.format(new Date(value));
  const formatDay = (value) => shortDay.format(new Date(value));

  /** Listelerde kısa tarih: "Bugün 13:22", "Dün", "3 gün önce", "12 Kas", "12 Kas 2025". */
  function formatRelative(value, now = new Date()) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const days = Math.round((startOfDay(date) - startOfDay(now)) / 86400000);
    if (days > 0 || days < -6) return (date.getFullYear() === now.getFullYear() ? shortDay : shortDayYear).format(date);
    const text = relativeDay.format(days, 'day');
    return `${text[0].toLocaleUpperCase('tr')}${text.slice(1)}${days === 0 ? ` ${time.format(date)}` : ''}`;
  }

  function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB'];
    let size = bytes;
    let unit = -1;
    do { size /= 1024; unit += 1; } while (size >= 1024 && unit < units.length - 1);
    return `${size.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} ${units[unit]}`;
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
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
    } catch {
      return null;
    }
  }

  function errorText(error) {
    if (error instanceof UserError) return error.message;
    switch (error?.name) {
      case 'NotAllowedError': return 'Tarayıcı bu klasöre erişime izin vermedi.';
      case 'NotFoundError': return 'Dosya veya klasör bulunamadı. Taşınmış ya da silinmiş olabilir.';
      case 'NoModificationAllowedError': return 'Dosya başka bir program tarafından kullanılıyor.';
      case 'QuotaExceededError': return 'Diskte yeterli yer yok.';
      default: return error?.message || 'Beklenmeyen bir hata oluştu.';
    }
  }

  Object.assign(WN, {
    UserError, ConflictError, WrongPasswordError,
    fold, terms, formatDate, formatTime, formatLongDay, formatDay, formatRelative, startOfDay, formatSize, stamp, extension, debounce, safeUrl, errorText,
  });
})(window.WN);
