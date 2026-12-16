/*
 * Arayüz yapı taşları. Kullanıcı verisi DOM'a yalnızca metin düğümü / attribute olarak girer;
 * uygulamanın hiçbir yerinde HTML dizesi birleştirilmez.
 */
(function (WN, $) {
  'use strict';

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

  // ---- Renkler
  // Kızılay renkleri. Koyu gri (slate): iş, not, gün; kırmızı: proje, şifre, yayın ve dikkat isteyen; açık gri: kalan her şey (dosya, komut, biten).
  const ICON_HUES = new Map(Object.entries({
    slate: 'task task-add note template today journal doing check chart status globe server shield',
    red: 'home folder key lock unlock release waiting alert',
  }).flatMap(([hue, names]) => names.split(' ').map((name) => [name, hue])));

  const hueOf = (iconName) => ICON_HUES.get(iconName) ?? 'gray';

  const STATUS_HUES = { planned: 'slate', active: 'slate', testing: 'slate', live: 'red', waiting: 'red', done: 'gray' };

  /** Yazıdan türeyen, değişmeyen sayı: aynı proje hep aynı kapak desenini alır. */
  const seedOf = (text) => [...text].reduce((hash, letter) => Math.imul(hash ^ letter.codePointAt(0), 16777619) >>> 0, 2166136261);


  const VARIANTS = { '': 'btn-light', primary: 'btn-primary', danger: 'btn-outline-danger', open: 'btn-open' };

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

  function select(options, value) {
    return el('select.form-select', {}, options.map(([key, text]) => el('option', { value: key, text, prop: { selected: key === value } })));
  }

  /** Durum rozeti; proje başlığı ve Özet aynı işareti kullanır. */
  function status(key, label) {
    return el(`span.badge.status.${key}.hue-${STATUS_HUES[key]}`, {}, el(`span.dot.${key}`), label);
  }

  /** Simge karosu. Rengi simgeden gelir; projeye ya da türe bağlıysa hue ile verilir. */
  function tile(iconName, hue = hueOf(iconName)) {
    return el(`span.tile.hue-${hue}`, {}, icon(iconName));
  }

  const FILE_ICONS = new Map(Object.entries({
    'file-text': 'doc docx rtf odt txt md log ini conf config env', 'file-pdf': 'pdf', 'file-sheet': 'xls xlsx xlsm csv ods', 'file-slides': 'ppt pptx odp',
    'file-zip': 'zip rar 7z gz tar', 'file-image': 'png jpg jpeg gif webp bmp ico avif svg',
    'file-code': 'json xml yml yaml sql cs js mjs ts tsx jsx css scss html cshtml csproj sln ps1 bat cmd sh py java',
  }).flatMap(([name, extensions]) => extensions.split(' ').map((extension) => [extension, name])));

  const fileIcon = (name) => FILE_ICONS.get(WN.extension(name)) ?? 'file';

  const PROJECT_ICONS = {
    planned: 'folder-planned', active: 'folder-active', testing: 'folder-testing', live: 'folder-live', waiting: 'folder-waiting', done: 'folder-done',
  };

  /** Projenin simgesi durumunu da anlatır; menü, proje başlığı ve Özet aynısını kullanır. */
  function projectIcon({ folder, status: key, archived }, missing) {
    if (folder === '') return 'inbox';
    if (missing) return 'folder-missing';
    return archived ? 'archive' : PROJECT_ICONS[key];
  }

  /** Projenin rengi de durumundan gelir; menüde, kapakta ve listelerde aynıdır. Klasörü bulunamayan proje dikkat ister. */
  function projectHue({ status: key, archived }, missing) {
    if (missing) return 'red';
    return archived ? 'gray' : STATUS_HUES[key];
  }

  /**
   * Kayıt listesi: simge, başlık, altında kısa bilgi ve tarih. rows: { icon, title, detail, at, click }.
   * icon yerine durum noktası (dot), at yerine hazır yazı (when), detail yerine kod (code) verilebilir; late, yazıyı gecikmiş gösterir.
   * hue, karonun simgeden gelen rengini değiştirir.
   * action satırın sağındaki ayrı düğmedir; hint üzerine gelince görünür.
   */
  function records(rows) {
    return el('ul.records', {}, rows.map((row) => el(`li${row.highlight ? '.highlight' : ''}`, {}, el('button.record', { type: 'button', title: row.hint, on: { click: row.click } },
      row.dot ? el(`span.tile.hue-${STATUS_HUES[row.dot]}`, {}, el(`span.dot.${row.dot}`)) : tile(row.icon, row.hue),
      el('strong', { text: row.title }),
      row.code ? el('small.code', { text: row.code }) : el('small', { text: row.detail }),
      row.when && el(`small.when${row.late ? '.late' : ''}`, { text: row.when }),
      row.at && el('small.when', { text: WN.formatRelative(row.at), title: WN.formatDate(row.at) })), row.action)));
  }

  /** Kartın başlık satırı: renkli simge, ad ve sağındakiler. */
  const cardHead = (iconName, title, ...rest) => el('header.card-head', {}, tile(iconName), el('h2', { text: title }), rest);

  /** Sayfa içi kaydırma. .home'a CSS'te scroll-behavior verilmez: yenilenen sayfa eski yerine kayarak değil, anında dönmelidir. */
  const reveal = (node) => node?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

  const SCENES = { task: 'tasks', note: 'notes', key: 'vault', 'file-text': 'files' };

  function empty(iconName, title, text, ...actions) {
    return el('div.empty', {}, SCENES[iconName] ? scene(SCENES[iconName]) : tile(iconName),
      el('h3', { text: title }), el('p', { text }), actions.length ? el('div.actions', {}, actions) : null);
  }

  function toast(message, kind = 'info') {
    const $toast = el(`div.notification.${kind}`, {}, tile(kind === 'error' ? 'alert' : 'check'), el('span', { text: message }));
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
  function modal({ title, body, submit, variant = 'primary', onSubmit, cancel = 'Vazgeç', wide = false, bodyClass, extra, onClose }) {
    const $error = el('p.form-error', { role: 'alert' });
    const $submit = submit && button(submit, { variant, type: 'submit' });
    const $cancel = button(cancel, { click: () => close() });
    const $form = el('form', { novalidate: true },
      el('header', {}, el('h2', { text: title }), iconButton('Kapat', 'close', () => close())),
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
      toast('Panoya kopyalanamadı. Sayfaya bir kez tıklayıp yeniden deneyin.', 'error');
    }
  }

  WN.ui = {
    el, svg, icon, scene, button, iconButton, field, checkbox, select, status, tile, hueOf, seedOf,
    projectIcon, projectHue, fileIcon, records, cardHead, reveal, empty, toast, reportError, modal, confirm, copy,
  };
})(window.WN, window.jQuery);
