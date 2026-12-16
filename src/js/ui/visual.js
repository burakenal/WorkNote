/*
 * Görsel parçalar: sayfa başlığı, proje kapağı, halka grafik ve ilerleme halkası. Renkler app.css'teki .hue-… tonlarından gelir.
 * Kapak projenin kimliğinden üretilir; saklanmaz, her açılışta aynı çıkar.
 */
(function (WN) {
  'use strict';

  const { el, svg, scene, seedOf } = WN.ui;

  // ---- Proje kapağı
  /** Aynı tohum hep aynı diziyi üretir (mulberry32). */
  function randomFrom(seed) {
    let state = seed;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let value = Math.imul(state ^ (state >>> 15), state | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Kapak dar alanda üstten ve alttan kırpılır; kırmızı vurgu (c-spark) bu yüzden hep ortaya yakın durur.
  const PATTERNS = [
    function rings(random) {
      const x = 236 + random() * 40;
      const y = 14 + random() * 24;
      return [[92, 'c-1'], [66, 'c-2'], [42, 'c-3'], [20, 'c-4']].map(([r, shade]) => svg('circle', { class: shade, cx: x, cy: y, r }))
        .concat(svg('circle', { class: 'c-spark', cx: x - 118, cy: 46 + random() * 10, r: 8 }));
    },
    function hills(random) {
      const sun = svg('circle', { class: 'c-spark', cx: 146 + random() * 20, cy: 42, r: 9 });
      const [back, ...front] = ['c-1', 'c-2', 'c-4'].map((shade, index) => {
        const top = 30 + index * 20 + random() * 8;
        const lean = 24 + random() * 22;
        return svg('path', { class: shade, d: `M${40 + index * 46} 96C${130 + index * 18} ${96 - lean / 2} ${170 + index * 12} ${top - lean} ${232 + index * 10} ${top}S300 ${top - 16} 320 ${top - 24}V96Z` });
      });
      return [back, sun, ...front];
    },
    function blocks(random) {
      const shades = ['c-1', 'c-2', 'c-3', 'c-4'];
      const size = 32;
      const spark = 4 + Math.floor(random() * 4); // orta sıra
      return Array.from({ length: 12 }, (_, index) => {
        const x = 192 + (index % 4) * size;
        const y = Math.floor(index / 4) * size;
        const shade = index === spark ? 'c-spark' : shades[Math.floor(random() * shades.length)];
        const shape = Math.floor(random() * 4);
        if (shape === 0) return svg('circle', { class: shade, cx: x + size / 2, cy: y + size / 2, r: size / 2 - 3 });
        if (shape === 1) return svg('path', { class: shade, d: `M${x} ${y}h${size}a${size} ${size} 0 0 1-${size} ${size}z` });
        if (shape === 2) return svg('path', { class: shade, d: `M${x + size} ${y + size}h-${size}a${size} ${size} 0 0 1 ${size}-${size}z` });
        return svg('rect', { class: shade, x: x + 3, y: y + 3, width: size - 6, height: size - 6, rx: 7 });
      });
    },
    function bars(random) {
      return Array.from({ length: 8 }, (_, index) => {
        const height = 26 + random() * 62;
        return svg('rect', { class: ['c-1', 'c-2', 'c-4'][index % 3], x: 176 + index * 18, y: 96 - height, width: 12, height: height + 8, rx: 6 });
      }).concat(svg('circle', { class: 'c-spark', cx: 138 + random() * 16, cy: 42 + random() * 12, r: 8 }));
    },
  ];

  function cover({ id }) {
    const seed = seedOf(id);
    return svg('svg', { class: 'cover', viewBox: '0 0 320 96', preserveAspectRatio: 'xMaxYMid slice', 'aria-hidden': 'true' },
      PATTERNS[(seed >>> 4) % PATTERNS.length](randomFrom(seed)));
  }

  // ---- Sayfa başlığı
  /** Bugün, Günlük ve Özet'in renkli başlığı. hint: gün ya da aralık; line: bir cümlelik durum; aside: çizimin yanındaki öğe. */
  function hero({ hue, art, title, hint, line, aside, extra, actions }) {
    return el(`header.hero.hue-${hue}`, {},
      el('div.hero-text', {},
        el('div.hero-title', {}, el('h1', { text: title }), hint, extra),
        line,
        el('div.actions', {}, actions)),
      aside, scene(art));
  }

  // ---- Halka grafikler
  const RADIUS = 42;

  const arc = (attrs) => svg('circle', { cx: 56, cy: 56, r: RADIUS, pathLength: 100, ...attrs });

  /**
   * Dağılım halkası ve açıklaması. parts: [{ key, label, count }]; renk key'den gelir (.series-<key>).
   * Dilimin ya da açıklamadaki satırın üzerine gelince ortada o dilimin sayısı görünür.
   */
  function donut(parts, total, unit) {
    const GAP = parts.length > 1 ? 1.6 : 0; // dilimler arasında zemin görünür
    const $value = el('strong', { text: total.toLocaleString('tr-TR') });
    const $label = el('small', { text: unit });
    const marks = new Map();
    let start = 0;

    function activate(part) {
      $value.text((part?.count ?? total).toLocaleString('tr-TR'));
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
      const $row = el('li', { on: hover }, el(`span.swatch.series-${part.key}`), part.label, el('strong', { text: part.count.toLocaleString('tr-TR') }));
      marks.set(part.key, { slice, $row });
      return slice;
    });

    return el('div.donut', {},
      el('div.donut-figure', { 'aria-hidden': 'true' },
        svg('svg', { viewBox: '0 0 112 112' }, arc({ class: 'ring-track' }), slices),
        el('div.donut-center', {}, $value, $label)),
      el('ul.split-legend', {}, parts.map(({ key }) => marks.get(key).$row)));
  }

  /** İlerleme halkası: ortasında "3/7". */
  function ring(done, total, label) {
    return el('div.ring', { role: 'img', 'aria-label': `${label}: ${total} işten ${done} tanesi` },
      el('div.donut-figure', {},
        svg('svg', { viewBox: '0 0 112 112' }, arc({ class: 'ring-track' }),
          done > 0 && arc({ class: 'ring-value', 'stroke-dasharray': `${(done / total) * 100} 100` })),
        el('div.donut-center', {}, el('strong', { text: `${done}/${total}` }))),
      el('small', { text: label }));
  }

  /** Yatay ilerleme çubuğu; yanında yazısı durur, kendisi süstür. */
  function meter(done, total) {
    return el('span.meter', { 'aria-hidden': 'true' }, el('span').css('width', `${total ? (done / total) * 100 : 0}%`));
  }

  WN.visual = { cover, hero, donut, ring, meter };
})(window.WN);
