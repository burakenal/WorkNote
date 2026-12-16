/* Projenin komut ve SQL parçaları: proje özetindeki kart ve düzenleme penceresi. WorkNote komutu çalıştırmaz, yalnızca kopyalar. */
(function (WN) {
  'use strict';

  const { t } = WN;
  const { el, button, iconButton, field, select, records, cardHead, modal, confirm, copy } = WN.ui;

  const KINDS = [['command', t('Komut'), 'terminal'], ['sql', 'SQL', 'database']];
  const ROWS = 8;
  const PREVIEW = 600; // üzerine gelince görünen metin

  const iconOf = (kind) => KINDS.find(([key]) => key === kind)[2];
  const firstLine = (body) => body.split('\n').map((line) => line.trim()).find(Boolean) ?? '';

  /** options.snippetId: aramadan gelinen parça. */
  function card({ ws, project, options }) {
    const $card = el('section.card.snippets', { 'aria-label': t('Komutlar') });
    let expanded = false;

    function draw() {
      const snippets = ws.repo.snippets(project.id);
      if (snippets.findIndex((snippet) => snippet.id === options.snippetId) >= ROWS) expanded = true;
      const shown = expanded ? snippets : snippets.slice(0, ROWS);
      $card.toggleClass('slim', !snippets.length).empty().append(
        cardHead(t('Komutlar'),
          el('span.spacer'),
          button(t('Komut ekle'), { small: true, click: () => edit(null) })),
        snippets.length
          ? records(shown.map((snippet) => ({
            title: snippet.title, code: snippet.body.slice(0, 200).replace(/\s+/g, ' '), hint: snippet.body.slice(0, PREVIEW),
            highlight: snippet.id === options.snippetId,
            click: () => edit(snippet),
            action: iconButton(t('Kopyala: {title}', { title: snippet.title }), 'copy', () => copy(snippet.body, t('"{title}" kopyalandı.', { title: snippet.title }))),
          })))
          : el('p.card-empty', { text: t('Sık kullandığınız komutları ve SQL sorgularını ekleyin; buradan tek tıkla kopyalanır.') }),
        shown.length < snippets.length && el('footer.card-foot', {}, el('button.link', {
          type: 'button', text: t('Tümünü göster ({count})', { count: snippets.length }), on: { click: () => { expanded = true; draw(); } },
        })));
    }

    function edit(snippet) {
      const $title = el('input', { type: 'text', val: snippet?.title ?? '', maxlength: 120 });
      const $kind = select(KINDS, snippet?.kind ?? 'command');
      const $body = el('textarea.code', { rows: 12, val: snippet?.body ?? '', spellcheck: 'false', wrap: 'off' });
      const dialog = modal({
        title: snippet ? t('Komutu düzenle') : t('Komut ekle'),
        wide: true,
        body: [
          el('div.field-row', {}, field(t('Ad'), $title, t('Boş bırakırsanız ilk satır görünür.')), field(t('Tür'), $kind)),
          field(t('Metin'), $body, t('Şifrelenmez. Parola geçen bağlantı cümlelerini Bilgiler sekmesine kaydedin.')),
        ],
        extra: snippet && button(t('Komutu sil'), {
          variant: 'danger', icon: 'trash', click: async () => {
            const accepted = await confirm({
              title: t('Komut silinsin mi?'), text: t('"{title}" silinir. Yalnızca yedekten geri getirilebilir.', { title: snippet.title }), submit: t('Komutu sil'),
            });
            if (!accepted) return;
            dialog.close();
            ws.repo.deleteSnippet(snippet.id);
            draw();
            await ws.save();
          },
        }),
        submit: t('Kaydet'),
        onSubmit: async () => {
          // Sondaki satır sonu kalırsa komut, terminale yapıştırılır yapıştırılmaz çalışır.
          const body = $body.val().replace(/^(\s*\n)+/, '').trimEnd();
          if (!body) throw new WN.UserError(t('Komutu ya da sorguyu yazın.'));
          ws.repo.saveSnippet({
            id: snippet?.id, project_id: project.id, title: $title.val().trim() || firstLine(body).slice(0, 120), kind: $kind.val(), body,
          });
          draw();
          await ws.save();
        },
      });
    }

    draw();
    return $card;
  }

  WN.snippets = { card, iconOf, PREVIEW };
})(window.WN);
