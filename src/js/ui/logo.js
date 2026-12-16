/*
 * Çalışma alanı ve proje logoları. Seçilen görsel küçültülüp PNG'ye çevrilir ve veritabanında saklanır;
 * özgün dosyaya bağlı kalmaz, çalışma alanıyla ve yedeklerle birlikte taşınır.
 */
(function (WN) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, projectIcon, reportError } = WN.ui;

  // Ekranda en çok 92×38 px görünür; yüksek çözünürlüklü ekranlar için yaklaşık dört katı saklanır.
  const MAX_WIDTH = 368;
  const MAX_HEIGHT = 144;
  const MAX_FILE = 10 * 1024 * 1024;
  const PNG = 'data:image/png;base64,';

  async function fromFile(file) {
    if (file.size > MAX_FILE) throw new WN.UserError(t('Görsel çok büyük. En fazla 10 MB olabilir.'));
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode().catch(() => { throw new WN.UserError(t('Bu dosya görsel olarak açılamadı. PNG, JPG, WebP veya SVG seçin.')); });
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

  /** Beyaz zeminli logo; yoksa null. small: satır içinde, simge boyunda. Veritabanından gelen değer PNG değilse kullanılmaz. */
  function tile(value, { small = false } = {}) {
    return value?.startsWith(PNG) ? el(`span.logo-tile${small ? '.small' : ''}`, {}, el('img', { src: value, alt: '', draggable: 'false' })) : null;
  }

  /** Çalışma alanının işareti: logosu, yoksa WorkNote simgesi. */
  const mark = (value) => tile(value) ?? icon('logo');

  /** Menüde ve aramada projenin işareti: logosu, yoksa klasör simgesi. Klasör bulunamadıysa uyarı simgesi logonun yerine geçer. */
  const projectMark = (project, missing) => (missing ? null : tile(project.logo, { small: true })) ?? icon(projectIcon(project, missing));

  /** Logo seçme alanı. fallback: logo yokken önizlemede duran simge. value(): seçili logo ya da ''. */
  function field(initial, { id, hint, fallback = null }) {
    let value = initial;
    const $input = el('input', { type: 'file', id, accept: 'image/png,image/jpeg,image/webp,image/svg+xml' }).prop('hidden', true);
    const $row = el('div.logo-field');

    function draw() {
      const preview = tile(value) ?? fallback;
      $row.empty().append(
        preview && el('span.logo-preview', {}, preview),
        button(value ? t('Logoyu değiştir') : t('Logo seç'), { click: () => $input[0].click() }),
        value && button(t('Logoyu kaldır'), { click: () => { value = ''; draw(); } }));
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
        el('label.form-label', { for: id, text: 'Logo' }), $row, $input,
        el('p.form-text', { text: `${hint} ${t('PNG, JPG, WebP veya SVG.')}` })),
    };
  }

  const workspaceField = (initial) => field(initial, {
    id: 'workspace-logo', hint: t('Menünün üstünde ve son çalışma alanları listesinde görünür.'), fallback: icon('logo'),
  });

  const projectField = (initial = '') => field(initial, {
    id: 'project-logo', hint: t('Proje adının yanında, menüde ve Özet\'te görünür; kare logo küçükken daha iyi okunur.'),
  });

  WN.logo = { tile, mark, projectMark, workspaceField, projectField };
})(window.WN);
