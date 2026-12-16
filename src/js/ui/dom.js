/*
 * Arayüz yapı taşları. Kullanıcı verisi DOM'a yalnızca metin düğümü / attribute olarak girer;
 * uygulamanın hiçbir yerinde HTML dizesi birleştirilmez.
 */
(function (WN, $) {
  'use strict';

  const { t } = WN;

  const SVG = 'http://www.w3.org/2000/svg';

  /** el('button.btn.btn-primary', { text, on: { click } }, ...çocuklar) */
  function el(spec, attrs = {}, ...children) {
    const [tag, ...classes] = spec.split('.');
    const $node = $(document.createElement(tag || 'div')).addClass(classes);
    for (const [name, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (name === 'text') $node.text(value);
      else if (name === 'on') Object.entries(value).forEach(([event, handler]) => $node.on(event, handler));
      else if (name === 'val') $node.val(value);
      else if (name === 'prop') $node.prop(value);
      else $node.attr(name, value === true ? '' : value);
    }
    for (const child of children.flat(Infinity)) {
      if (child === null || child === undefined || child === false) continue;
      $node.append(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return $node;
  }

  /** SVG öğesi; özellikler attribute olarak yazılır. */
  function svg(tag, attrs = {}, ...children) {
    const node = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    node.append(...children.flat(Infinity).filter(Boolean));
    return node;
  }

  const icon = (name) => svg('svg', { class: 'icon', 'aria-hidden': 'true' }, svg('use', { href: `#i-${name}` }));

  /** Büyük çizim (src/art). */
  const scene = (name) => svg('svg', { class: `scene scene-${name}`, 'aria-hidden': 'true' }, svg('use', { href: `#art-${name}` }));

  const VARIANTS = { '': 'btn-light', primary: 'btn-primary', danger: 'btn-outline-danger' };

  /** variant: VARIANTS anahtarlarından biri; small: satır içi küçük düğme. Ana düğme de kırmızı olduğundan silme düğmeleri her zaman uyarı simgesi taşır. */
  function button(label, { variant = '', icon: iconName = variant === 'danger' ? 'alert' : null, small = false, click, type = 'button', ...attrs } = {}) {
    return el(`button.btn.${VARIANTS[variant]}${small ? '.btn-sm' : ''}`, { type, on: click ? { click } : {}, ...attrs },
      iconName && icon(iconName), label);
  }

  function iconButton(label, iconName, click, attrs = {}) {
    return el('button.icon-btn', { type: 'button', title: label, 'aria-label': label, on: { click }, ...attrs }, icon(iconName));
  }

  let fieldId = 0;
  function field(label, $control, hint) {
    fieldId += 1;
    const id = `f${fieldId}`;
    $control.attr('id', id).addClass($control.is('select') ? 'form-select' : 'form-control');
    if (hint) $control.attr('aria-describedby', `${id}-hint`);
    return el('div.field', {}, el('label.form-label', { for: id, text: label }), $control, hint && el('p.form-text', { id: `${id}-hint`, text: hint }));
  }

  function checkbox(label, checked) {
    const $input = el('input.form-check-input', { type: 'checkbox', prop: { checked: !!checked } });
    return { $input, $node: el('label.form-check', {}, $input, el('span', { text: label })) };
  }

  /** Onay kutulu seçim listesi; birden çok satır varsa üstünde "Tümünü seç" durur. rows: { title, detail }, count: satır sayısı, chosen(): seçilen satırlar. */
  function pickList(rows) {
    const items = rows.map((row) => ({ row, $input: el('input.form-check-input', { type: 'checkbox' }) }));
    const $all = el('input.form-check-input', { type: 'checkbox' });
    const checked = () => items.filter(({ $input }) => $input.prop('checked'));
    const sync = () => {
      const { length } = checked();
      $all.prop({ checked: length === items.length, indeterminate: length > 0 && length < items.length });
    };
    $all.on('change', () => items.forEach(({ $input }) => $input.prop('checked', $all.prop('checked'))));
    return {
      $nodes: [
        items.length > 1 && el('label.form-check', {}, $all, el('strong', { text: t('Tümünü seç') })),
        el('ul.pick-list', { on: { change: sync } }, items.map(({ row, $input }) => el('li', {}, el('label.form-check', {}, $input,
          el('span', {}, el('strong', { text: row.title }), el('small', { text: row.detail })))))),
      ],
      count: items.length,
      chosen: () => checked().map(({ row }) => row),
    };
  }

  function select(options, value) {
    return el('select.form-select', {}, options.map(([key, text]) => el('option', { value: key, text, prop: { selected: key === value } })));
  }

  /** Proje durumu: nokta ve ad. Proje başlığı ve Özet aynı işareti kullanır. */
  function status(key, label) {
    return el(`span.status.${key}`, {}, el(`span.dot.${key}`), label);
  }

  const FILE_ICONS = new Map(Object.entries({
    'file-text': 'doc docx rtf odt txt md log ini conf config env', 'file-pdf': 'pdf', 'file-sheet': 'xls xlsx xlsm csv ods', 'file-slides': 'ppt pptx odp',
    'file-zip': 'zip rar 7z gz tar', 'file-image': 'png jpg jpeg gif webp bmp ico avif svg',
    'file-code': 'json xml yml yaml sql cs js mjs ts tsx jsx css scss html cshtml csproj sln ps1 bat cmd sh py java',
  }).flatMap(([name, extensions]) => extensions.split(' ').map((extension) => [extension, name])));

  const fileIcon = (name) => FILE_ICONS.get(WN.extension(name)) ?? 'file';

  /** Menüde ve aramada projenin simgesi. Bütün projeler aynıdır; durum, adın yanındaki işaretten okunur. */
  function projectIcon({ folder, archived }, missing) {
    if (folder === '') return 'inbox';
    if (missing) return 'folder-missing';
    return archived ? 'archive' : 'folder';
  }

  /**
   * Kayıt listesi: başlık, altında kısa bilgi ve tarih. rows: { title, detail, at, click }.
   * Başa simge (icon) ya da durum noktası (dot) yalnızca satırları birbirinden ayırıyorsa konur; hepsinde aynı olacak simge verilmez.
   * at yerine hazır yazı (when), detail yerine kod (code) verilebilir; late, yazıyı gecikmiş gösterir.
   * action satırın sağındaki ayrı düğmedir; hint üzerine gelince görünür.
   */
  function records(rows) {
    return el('ul.records', {}, rows.map((row) => el(`li${row.highlight ? '.highlight' : ''}`, {}, el(`button.record${row.dot || row.icon ? '.marked' : ''}`, { type: 'button', title: row.hint, on: { click: row.click } },
      row.dot ? el(`span.dot.${row.dot}`) : row.icon && icon(row.icon),
      el('strong', { text: row.title }),
      row.code ? el('small.code', { text: row.code }) : el('small', { text: row.detail }),
      row.when && el(`small.when${row.late ? '.late' : ''}`, { text: row.when }),
      row.at && el('small.when', { text: WN.formatRelative(row.at), title: WN.formatDate(row.at) })), row.action)));
  }

  /** Kartın başlık satırı: ad ve sağındakiler. */
  const cardHead = (title, ...rest) => el('header.card-head', {}, el('h2', { text: title }), rest);

  /** Sayfa içi kaydırma. .home'a CSS'te scroll-behavior verilmez: yenilenen sayfa eski yerine kayarak değil, anında dönmelidir. */
  const reveal = (node) => node?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

  /** Boş durum. art: src/art içindeki çizim; yalnızca hiç kaydı olmayan ekranda verilir, hata ve yönlendirmede null'dır. */
  function empty(art, title, text, ...actions) {
    return el('div.empty', {}, art && scene(art),
      el('h3', { text: title }), el('p', { text }), actions.length ? el('div.actions', {}, actions) : null);
  }

  function toast(message, kind = 'info') {
    const $toast = el(`div.notification.${kind}`, {}, icon(kind === 'error' ? 'alert' : 'check'), el('span', { text: message }));
    // Açık <dialog> en üst katmandadır; bildirim onun içinde değilse arkada kalır.
    const $host = $('dialog[open]').last();
    if ($host.length) $host.append($toast.addClass('in-dialog'));
    else {
      // Art arda aynı işlem (örneğin kopyalama) aynı bildirimi üst üste yığmasın.
      $('#toasts .notification').filter((_, node) => node.textContent === message).remove();
      $('#toasts').append($toast);
    }
    setTimeout(() => $toast.remove(), kind === 'error' ? 8000 : 3500);
  }

  function reportError(error) {
    if (!(error instanceof WN.UserError)) console.error(error);
    toast(WN.errorText(error), 'error');
  }

  /**
   * Modal pencere. onSubmit birincil düğmeyle ya da Enter ile çalışır; hata fırlatırsa pencere açık kalır
   * ve mesaj pencerede gösterilir.
   */
  function modal({ title, body, submit, variant = 'primary', onSubmit, cancel = t('Vazgeç'), wide = false, bodyClass, extra, onClose }) {
    const $error = el('p.form-error', { role: 'alert' });
    const $submit = submit && button(submit, { variant, type: 'submit' });
    const $cancel = button(cancel, { click: () => close() });
    const $form = el('form', { novalidate: true },
      el('header', {}, el('h2', { text: title }), iconButton(t('Kapat'), 'close', () => close())),
      el(`div.modal-body${bodyClass ? `.${bodyClass}` : ''}`, {}, body, $error),
      el('footer', {}, extra, el('span.spacer'), $cancel, $submit));
    const $dialog = el(`dialog${wide ? '.wide' : ''}`, {}, $form).appendTo(document.body);

    function close() { $dialog[0].close(); }

    $dialog.on('close', () => { $dialog.remove(); onClose?.(); });
    $form.on('submit', async (event) => {
      event.preventDefault();
      if (!onSubmit || $submit.prop('disabled')) return;
      $error.text('');
      $submit.prop('disabled', true);
      try {
        await onSubmit();
        close();
      } catch (error) {
        if (!(error instanceof WN.UserError || error instanceof WN.WrongPasswordError)) console.error(error);
        $error.text(WN.errorText(error));
      } finally {
        $submit.prop('disabled', false);
      }
    });
    $dialog[0].showModal();
    // Alan yoksa odak düğmelere gider; silme onaylarında Enter yanlışlıkla silmesin diye "Vazgeç"e.
    const $field = $form.find('.modal-body').find('input, textarea, select').filter(':not([type=checkbox])').first();
    const $start = $field.length ? $field : variant === 'danger' || !$submit ? $cancel : $submit;
    $start.trigger('focus');
    return { close, $dialog };
  }

  function confirm({ title, text, submit, variant = 'danger' }) {
    return new Promise((resolve) => {
      let accepted = false;
      modal({ title, body: el('p', { text }), submit, variant, onSubmit: () => { accepted = true; }, onClose: () => resolve(accepted) });
    });
  }

  async function copy(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      toast(message);
    } catch {
      toast(t('Panoya kopyalanamadı. Sayfaya bir kez tıklayıp yeniden deneyin.'), 'error');
    }
  }

  const DRAG_START = 6; // px; daha kısa hareket tıklama sayılır

  /**
   * Kullanıcının sıraladığı liste; öğeler data-id taşır. Fareyle her yerinden, dokunmatik ekranda tutamaçtan (.grip) sürüklenir;
   * tutamaç odaktayken ok tuşları da taşır. Esc sürüklemeyi geri alır.
   * column: tek sütunlu, tutamaçsız liste. Yalnızca işaretçinin yüksekliğine bakılır, klavyede Alt+↑/↓ taşır.
   * onChange yalnızca sıra gerçekten değişince, yeni kimlik sırası ve taşınanın kimliğiyle çağrılır.
   */
  function sortable($list, onChange, { column = false } = {}) {
    const list = $list[0];
    const items = () => [...list.children];
    const order = () => items().map((item) => item.dataset.id);

    function label() {
      items().forEach((item, index, { length }) => {
        const grip = item.querySelector('.grip');
        grip?.setAttribute('aria-label', t('{name}: sırasını değiştir ({position}/{count})', { name: grip.dataset.name, position: index + 1, count: length }));
      });
    }

    function move(item, index) {
      list.insertBefore(item, items().filter((other) => other !== item)[index] ?? null);
      if (column) item.scrollIntoView({ block: 'nearest' }); // uzun liste, kenarına sürükledikçe kayar
      label();
    }

    function stepOf({ key, altKey, target }) {
      if (column) return altKey && { ArrowUp: -1, ArrowDown: 1 }[key];
      return target.closest('.grip') && { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[key];
    }

    /** İşaretçinin altındaki öğe. Sütunda işaretçi yana kaçabilir; listenin üstünde ilk, altında son öğe sayılır. */
    function itemAt({ clientX, clientY }) {
      if (!column) return items().find((item) => item.contains(document.elementFromPoint(clientX, clientY)));
      return items().find((item) => clientY < item.getBoundingClientRect().bottom) ?? items().at(-1);
    }

    $list.on('keydown', (event) => {
      const step = stepOf(event);
      if (!step) return;
      event.preventDefault();
      const item = event.target.closest('li');
      const index = items().indexOf(item) + step;
      if (index < 0 || index >= items().length) return;
      move(item, index);
      event.target.focus(); // taşınan öğe odağı yitirir
      onChange(order(), item.dataset.id);
    });

    $list.on('pointerdown', ({ originalEvent: down, target }) => {
      const item = target.closest('li');
      const onGrip = !!target.closest('.grip');
      if (!item || down.button !== 0 || (!onGrip && (down.pointerType !== 'mouse' || target.closest('.icon-btn')))) return;
      const before = order();
      const start = items().indexOf(item);
      const listeners = new AbortController();
      const on = (type, handler) => document.addEventListener(type, handler, { signal: listeners.signal });
      let state = 'waiting'; // waiting → dragging → (Esc) cancelled

      function finish() {
        listeners.abort();
        if (state === 'waiting') return;
        item.classList.remove('dragging');
        // Bırakınca gelen tıklama linki ya da projeyi açmasın.
        const swallow = (event) => { event.preventDefault(); event.stopPropagation(); };
        document.addEventListener('click', swallow, { capture: true });
        setTimeout(() => document.removeEventListener('click', swallow, { capture: true }));
        if (order().join() !== before.join()) onChange(order(), item.dataset.id);
      }

      function cancel() {
        if (state !== 'dragging') return;
        state = 'cancelled';
        item.classList.remove('dragging');
        move(item, start);
      }

      on('pointermove', (event) => {
        if (event.pointerId !== down.pointerId || state === 'cancelled') return;
        if (state === 'waiting') {
          if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < DRAG_START) return;
          state = 'dragging';
          item.classList.add('dragging');
        }
        const over = itemAt(event);
        if (over && over !== item) move(item, items().indexOf(over));
      });
      on('pointerup', finish);
      on('pointercancel', () => { cancel(); finish(); });
      on('keydown', (event) => { if (event.key === 'Escape') cancel(); });
    });

    label();
    return $list;
  }

  WN.ui = {
    el, svg, icon, scene, button, iconButton, field, checkbox, pickList, select, status,
    projectIcon, fileIcon, records, cardHead, reveal, empty, toast, reportError, modal, confirm, copy, sortable,
  };
})(window.WN, window.jQuery);
