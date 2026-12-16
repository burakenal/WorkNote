/* Görsel parçalar: sayfa başlığı, halka grafik ve ilerleme çubuğu. */
(function (WN) {
  'use strict';

  const { el, svg } = WN.ui;

  // ---- Sayfa başlığı
  /** Bugün, Günlük ve Özet'in başlığı. hint: gün ya da aralık; line: bir cümlelik durum; extra: adın yanındaki denetim. */
  function pageHead({ title, hint, line, extra, actions }) {
    return el('header.page-head', {},
      el('div.page-head-text', {}, el('div.page-title', {}, el('h1', { text: title }), hint, extra), line),
      el('div.actions', {}, actions));
  }

  // ---- Halka grafik
  const RADIUS = 42;

  const arc = (attrs) => svg('circle', { cx: 56, cy: 56, r: RADIUS, pathLength: 100, ...attrs });

  /**
   * Dağılım halkası ve açıklaması. parts: [{ key, label, count }]; renk key'den gelir (.series-<key>).
   * Dilimin ya da açıklamadaki satırın üzerine gelince ortada o dilimin sayısı görünür.
   */
  function donut(parts, total, unit) {
    const GAP = parts.length > 1 ? 1.6 : 0; // dilimler arasında zemin görünür
    const $value = el('strong', { text: total.toLocaleString(WN.locale) });
    const $label = el('small', { text: unit });
    const marks = new Map();
    let start = 0;

    function activate(part) {
      $value.text((part?.count ?? total).toLocaleString(WN.locale));
      $label.text(part?.label ?? unit);
      marks.forEach(({ slice, $row }, key) => {
        slice.classList.toggle('dim', !!part && part.key !== key);
        $row.toggleClass('active', part?.key === key);
      });
    }

    const slices = parts.map((part) => {
      const share = (part.count / total) * 100;
      const slice = arc({ class: `slice series-${part.key}`, 'stroke-dasharray': `${Math.max(share - GAP, 1)} 100`, 'stroke-dashoffset': -(start + GAP / 2) });
      start += share;
      const hover = { pointerenter: () => activate(part), pointerleave: () => activate(null) };
      for (const [event, handler] of Object.entries(hover)) slice.addEventListener(event, handler);
      const $row = el('li', { on: hover }, el(`span.swatch.series-${part.key}`), part.label, el('strong', { text: part.count.toLocaleString(WN.locale) }));
      marks.set(part.key, { slice, $row });
      return slice;
    });

    return el('div.donut', {},
      el('div.donut-figure', { 'aria-hidden': 'true' },
        svg('svg', { viewBox: '0 0 112 112' }, arc({ class: 'ring-track' }), slices),
        el('div.donut-center', {}, $value, $label)),
      el('ul.split-legend', {}, parts.map(({ key }) => marks.get(key).$row)));
  }

  /** Yatay ilerleme çubuğu; yanında yazısı durur, kendisi süstür. */
  function meter(done, total) {
    return el('span.meter', { 'aria-hidden': 'true' }, el('span').css('width', `${total ? (done / total) * 100 : 0}%`));
  }

  WN.visual = { pageHead, donut, meter };
})(window.WN);
