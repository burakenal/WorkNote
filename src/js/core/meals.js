/*
 * Yemek listesi. Sayfa ağa bağlanamadığı için liste portaldan kopyalanıp yapıştırılır; metindeki günler buradan ayrılır.
 * Portal sayfasının başlığı, menüsü ve alt yazısı da kopyalanır; bunlar atılır, yalnızca günler saklanır.
 */
(function (WN) {
  'use strict';

  // Portal her zaman Türkçedir; arayüzün dilinden etkilenmez.
  const MONTHS = ['ocak', 'subat', 'mart', 'nisan', 'mayis', 'haziran', 'temmuz', 'agustos', 'eylul', 'ekim', 'kasim', 'aralik'];
  const WEEKDAYS = new Set(['pazartesi', 'sali', 'carsamba', 'persembe', 'cuma', 'cumartesi', 'pazar']);

  /** "16 Aralık 2026" ya da "16 Aralık 2026 Çarşamba" → "2026-12-16"; tarih değilse null. */
  function dayOf(text) {
    const [, day, month, year, weekday] = /^(\d{1,2}) (\p{L}+) (\d{4})(?: (\p{L}+))?$/u.exec(text) ?? [];
    const index = MONTHS.indexOf(WN.fold(month));
    if (index < 0 || (weekday && !WEEKDAYS.has(WN.fold(weekday)))) return null;
    const date = new Date(Number(year), index, Number(day));
    return date.getDate() === Number(day) ? WN.dayKey(date) : null;
  }

  const sentence = (text) => text.charAt(0).toLocaleUpperCase('tr') + text.slice(1).toLocaleLowerCase('tr');

  /** "PİRİNÇ PİLAVI 280 KCAL" → { name: 'PİRİNÇ PİLAVI', kcal: 280 }; kalorisi yazılmamışsa kcal null'dır. */
  function dishOf(text) {
    const [, name, kcal] = /^(.+?)(?:\s*(\d+)\s*kcal\.?)?$/i.exec(text);
    return { name, kcal: kcal ? Number(kcal) : null };
  }

  /**
   * Yapıştırılan metindeki günler: { '2026-12-16': { dishes: [{ name: 'Pirinç pilavı', kcal: 280 }], total: 910 } }.
   * Günün sonu "TOPLAM" satırıdır. Tatil gününde toplam yoktur, tek satır açıklama yazar ("29 EKİM CUMHURİYET BAYRAMI"); o olduğu gibi kalır.
   */
  function parse(text) {
    const days = {};
    let current = null;
    for (const line of text.split(/[\t\r\n]+/).map((part) => part.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
      const day = dayOf(line);
      if (day) {
        current = days[day] = { dishes: [], total: null };
      } else if (line.startsWith('©')) {
        current = null;
      } else if (current && !WEEKDAYS.has(WN.fold(line))) {
        const [, total] = /^toplam\D*(\d+)/.exec(WN.fold(line)) ?? [];
        if (total) {
          current.total = Number(total);
          current = null;
        } else {
          current.dishes.push(dishOf(line));
        }
      }
    }
    for (const { dishes, total } of Object.values(days)) {
      if (total !== null || dishes.some(({ kcal }) => kcal !== null)) dishes.forEach((dish) => { dish.name = sentence(dish.name); });
    }
    return Object.fromEntries(Object.entries(days).filter(([, { dishes }]) => dishes.length).sort(([a], [b]) => a.localeCompare(b)));
  }

  /** Yeni liste, kapsadığı aralıkta eskisinin yerine geçer; aralığın dışındaki günler kalır. */
  function merge(known, added) {
    const days = Object.keys(added);
    const [first, last] = [days[0], days.at(-1)];
    return { ...Object.fromEntries(Object.entries(known).filter(([day]) => day < first || day > last)), ...added };
  }

  WN.meals = { parse, merge };
})(window.WN);
