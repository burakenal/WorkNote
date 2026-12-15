/*
 * Çalışma alanı logosu. Seçilen görsel küçültülüp PNG'ye çevrilir ve veritabanının ayarlarında saklanır;
 * özgün dosyaya bağlı kalmaz, çalışma alanıyla ve yedeklerle birlikte taşınır.
 */
(function (WN) {
  'use strict';

  const { el, icon, button, reportError } = WN.ui;

  // Menüde en çok 92×38 px görünür; yüksek çözünürlüklü ekranlar için yaklaşık dört katı saklanır.
  const MAX_WIDTH = 368;
  const MAX_HEIGHT = 144;
  const MAX_FILE = 10 * 1024 * 1024;
  const PNG = 'data:image/png;base64,';

  async function fromFile(file) {
    if (file.size > MAX_FILE) throw new WN.UserError('Görsel çok büyük. En fazla 10 MB olabilir.');
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode().catch(() => { throw new WN.UserError('Bu dosya görsel olarak açılamadı. PNG, JPG, WebP veya SVG seçin.'); });
      // Ölçüsü yazılmamış SVG 0 dönebilir.
      const width = image.naturalWidth || MAX_HEIGHT;
      const height = image.naturalHeight || MAX_HEIGHT;
      const fit = Math.min(MAX_WIDTH / width, MAX_HEIGHT / height);
      const ratio = file.type === 'image/svg+xml' ? fit : Math.min(fit, 1);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      const context = canvas.getContext('2d');
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** Logo varsa beyaz zeminli görsel, yoksa WorkNote simgesi. Veritabanından gelen değer PNG değilse kullanılmaz. */
  function mark(value) {
    return value?.startsWith(PNG) ? el('span.logo-tile', {}, el('img', { src: value, alt: '' })) : icon('logo');
  }

  /** Ayarlar'daki logo alanı. value(): seçili logo ya da ''. */
  function field(initial) {
    let value = initial;
    const $input = el('input', { type: 'file', id: 'workspace-logo', accept: 'image/png,image/jpeg,image/webp,image/svg+xml' }).prop('hidden', true);
    const $row = el('div.logo-field');

    function draw() {
      $row.empty().append(
        el('span.logo-preview', {}, mark(value)),
        button(value ? 'Logoyu değiştir' : 'Logo seç', { click: () => $input[0].click() }),
        value && button('Logoyu kaldır', { click: () => { value = ''; draw(); } }));
    }

    $input.on('change', async () => {
      const [file] = $input[0].files;
      $input[0].value = ''; // aynı dosya yeniden seçilebilsin
      if (!file) return;
      try {
        value = await fromFile(file);
        draw();
      } catch (error) {
        reportError(error);
      }
    });
    draw();
    return {
      value: () => value,
      $node: el('div.field', {},
        el('label.form-label', { for: 'workspace-logo', text: 'Logo' }), $row, $input,
        el('p.form-text', { text: 'Menünün üstünde ve son çalışma alanları listesinde görünür. PNG, JPG, WebP veya SVG.' })),
    };
  }

  WN.logo = { fromFile, mark, field };
})(window.WN);
