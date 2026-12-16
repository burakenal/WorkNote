/*
 * Arayüz dili. Kodda metnin Türkçesi yazılır: t('Kaydet'). Öbür dillerin karşılıkları src/js/lang/ altındadır;
 * derleme (build/texts.mjs) karşılığı olmayan metin bulursa durur.
 *
 * - {ad} yerine verilen değer girer; sayılar dilin biçimiyle yazılır: t('{count} iş bitti', { count })
 * - count verilirse ve karşılık [tekil, çoğul] ise uygun olan seçilir.
 * - '#' ve sonrası görünmez; Türkçesi aynı, çevirisi farklı metinleri ayırır: t('Aç#kasa')
 *
 * Metinler sayfa açılırken bir kez okunur, dil değişince sayfa yenilenir. Seçim tema gibi tarayıcıda kalır.
 */
window.WN = window.WN || {};
(function (WN) {
  'use strict';

  const KEY = 'worknote.language';
  // en-GB: 24 saat, gün-ay-yıl sırası ve pazartesiyle başlayan hafta Türkçedekiyle aynıdır.
  const LANGUAGES = { tr: { name: 'Türkçe', locale: 'tr-TR' }, en: { name: 'English', locale: 'en-GB', texts: WN.english } };

  const saved = localStorage.getItem(KEY);
  const language = Object.hasOwn(LANGUAGES, saved) ? saved : 'tr';
  const { locale, texts = {} } = LANGUAGES[language];
  const plural = new Intl.PluralRules(locale);

  function t(text, values = {}) {
    const found = texts[text] ?? text.replace(/#.*$/, '');
    const chosen = typeof found === 'string' ? found : found[plural.select(values.count) === 'one' ? 0 : 1];
    return chosen.replace(/\{(\w+)\}/g, (whole, name) => {
      const value = values[name] ?? whole;
      return typeof value === 'number' ? value.toLocaleString(locale) : value;
    });
  }

  document.documentElement.lang = language;

  Object.assign(WN, {
    t, language, locale,
    /** Seçilebilen diller, kendi dillerindeki adlarıyla: [['tr', 'Türkçe'], …] */
    languages: Object.entries(LANGUAGES).map(([key, { name }]) => [key, name]),
    /** Sayfayı yeniler; kaydedilmemiş not olabilecek yerde WN.shell.changeLanguage kullanılır. */
    setLanguage(next) {
      localStorage.setItem(KEY, next);
      window.location.reload();
    },
  });
})(window.WN);
