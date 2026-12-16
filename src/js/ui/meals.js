/* Bugün sayfasındaki Yemek kartı: seçilen günün menüsü ve listeyi portaldan yapıştırma penceresi. */
(function (WN) {
  'use strict';

  const { t } = WN;
  const { el, button, iconButton, field, toast, modal } = WN.ui;

  const PORTAL = 'https://turkkizilayi.sharepoint.com/sites/bizkizilay/Sayfalar/Yemekler.aspx';

  /** "12 gün okundu: 16 – 31 Aralık 2026" */
  function summary(days) {
    const list = Object.keys(days);
    return t('{count} gün okundu: {range}', { count: list.length, range: WN.formatDayRange(WN.fromDayKey(list[0]), WN.fromDayKey(list.at(-1))) });
  }

  /** Yapıştırılan metin saklanmaz; portalın geri kalanı da içinde olabilir. Yalnızca ayrılan günler kaydedilir. */
  function update(ws, onDone) {
    const $text = el('textarea', { rows: 4, spellcheck: 'false' });
    const $result = el('p.hint', { role: 'status' });
    const none = t('Metinde yemek listesi bulunamadı. Portal sayfasında Ctrl+A ve Ctrl+C ile sayfanın tamamını kopyalayın.');
    const read = () => WN.meals.parse($text.val());
    $text.on('input', () => {
      const days = read();
      $result.text(Object.keys(days).length ? summary(days) : $text.val().trim() && none);
    });
    modal({
      title: t('Yemek listesini güncelle'),
      body: [
        el('ol.meal-steps', {},
          el('li', {}, el('a', { href: PORTAL, target: '_blank', rel: 'noopener noreferrer', text: t('Portaldaki yemek listesini açın.') })),
          el('li', { text: t('Orada Ctrl+A, sonra Ctrl+C ile sayfayı kopyalayın.') }),
          el('li', { text: t('Buraya dönüp Ctrl+V ile yapıştırın.') })),
        field(t('Kopyalanan sayfa'), $text, t('Portal, listeyi bugünden başlatır. Geçmiş günler için oradaki tarihi değiştirin.')),
        $result,
      ],
      submit: t('Kaydet'),
      onSubmit: async () => {
        const days = read();
        if (!Object.keys(days).length) throw new WN.UserError(none);
        ws.repo.saveMeals(WN.meals.merge(ws.repo.meals(), days));
        onDone();
        if (await ws.save({ sparse: true })) toast(t('Yemek listesi güncellendi.'));
      },
    });
  }

  /** Oklar menüsü olan günler arasında gezer, hafta sonunu atlar; takvimden her gün seçilebilir. */
  function card(ws) {
    let picked = null; // null: bugün; sayfa gece yarısından sonra da açık kalsa doğru gün görünür
    const show = (day) => { picked = day === WN.dayKey() ? null : day; draw(); };

    const $previous = iconButton(t('Önceki menü'), 'previous', () => show($previous.data('day')));
    const $next = iconButton(t('Sonraki menü'), 'chevron', () => show($next.data('day')));
    const $date = el('input.form-control', { type: 'date', 'aria-label': t('Menünün günü'), on: { change: () => { if ($date.val()) show($date.val()); }, blur: () => draw() } });
    const $today = button(t('Bugün'), { small: true, click: () => show(WN.dayKey()) });
    const $weekday = el('small');
    const $nav = el('div.meal-nav', {}, $previous, $date, $next, $weekday, $today);
    const $menu = el('div.meal-menu', { 'aria-live': 'polite' });
    const $update = el('div.meal-update');
    const $card = el('section.card.meals', { 'aria-label': t('Yemek') }, el('h2', { text: t('Yemek') }), $nav, $menu, $update);

    function menuOf({ dishes, total }) {
      return el('ul', {},
        dishes.map(({ name, kcal }) => el('li', {}, name, kcal !== null && el('small', { text: String(kcal) }))),
        total !== null && el('li.meal-total', { text: t('Toplam {count} kcal', { count: total }) }));
    }

    function draw() {
      const meals = ws.repo.meals();
      const days = Object.keys(meals).sort();
      const day = picked ?? WN.dayKey();
      const open = () => update(ws, draw);
      $nav.prop('hidden', !days.length);
      $update.empty();
      if (!days.length) {
        $menu.empty().append(el('p.hint', { text: t('Portaldaki yemek listesini bir kez yapıştırın; günün menüsü burada görünür.') }));
        $update.append(button(t('Listeyi al'), { click: open }));
        return;
      }
      if ($date.val() !== day) $date.val(day);
      $weekday.text(WN.formatWeekday(WN.fromDayKey(day)));
      for (const [$button, target] of [[$previous, days.findLast((other) => other < day)], [$next, days.find((other) => other > day)]]) {
        $button.data('day', target).prop('disabled', !target);
      }
      $today.prop('disabled', picked === null);
      const ended = day > days.at(-1);
      $menu.empty().append(meals[day] ? menuOf(meals[day])
        : el('p.hint', { text: ended ? t('Alınan liste {date} tarihinde bitiyor.', { date: WN.formatDay(WN.fromDayKey(days.at(-1))) }) : t('Bu gün için menü yok.') }));
      $update.append(ended ? button(t('Listeyi güncelle'), { small: true, click: open }) : iconButton(t('Listeyi güncelle'), 'refresh', open));
    }

    draw();
    return { $card, draw };
  }

  Object.assign(WN.meals, { card });
})(window.WN);
