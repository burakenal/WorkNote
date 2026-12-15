/* Projenin komut ve SQL parçaları: proje özetindeki kart ve düzenleme penceresi. WorkNote komutu çalıştırmaz, yalnızca kopyalar. */
(function (WN) {
  'use strict';

  const { el, button, iconButton, field, select, records, modal, confirm, copy } = WN.ui;

  const KINDS = [['command', 'Komut', 'terminal'], ['sql', 'SQL', 'database']];
  const ROWS = 8;
  const PREVIEW = 600; // üzerine gelince görünen metin

  const iconOf = (kind) => KINDS.find(([key]) => key === kind)[2];
  const firstLine = (body) => body.split('\n').map((line) => line.trim()).find(Boolean) ?? '';

  /** options.snippetId: aramadan gelinen parça. */
  function card({ ws, project, options }) {
    const $card = el('section.card.snippets', { 'aria-label': 'Komutlar' });
    let expanded = false;

    function draw() {
      const snippets = ws.repo.snippets(project.id);
      if (snippets.findIndex((snippet) => snippet.id === options.snippetId) >= ROWS) expanded = true;
      const shown = expanded ? snippets : snippets.slice(0, ROWS);
      $card.toggleClass('slim', !snippets.length).empty().append(
        el('header.card-head', {},
          el('h2', { text: 'Komutlar' }),
          el('span.spacer'),
          button('Komut ekle', { icon: 'plus', small: true, click: () => edit(null) })),
        snippets.length
          ? records(shown.map((snippet) => ({
            icon: iconOf(snippet.kind), title: snippet.title, code: snippet.body.slice(0, 200).replace(/\s+/g, ' '), hint: snippet.body.slice(0, PREVIEW),
            highlight: snippet.id === options.snippetId,
            click: () => edit(snippet),
            action: iconButton(`Kopyala: ${snippet.title}`, 'copy', () => copy(snippet.body, `"${snippet.title}" kopyalandı.`)),
          })))
          : el('p.card-empty', { text: 'Sık kullandığınız komutları ve SQL sorgularını ekleyin; buradan tek tıkla kopyalanır.' }),
        shown.length < snippets.length && el('footer.card-foot', {}, el('button.link', {
          type: 'button', text: `Tümünü göster (${snippets.length})`, on: { click: () => { expanded = true; draw(); } },
        })));
    }

    function edit(snippet) {
      const $title = el('input', { type: 'text', val: snippet?.title ?? '', maxlength: 120 });
      const $kind = select(KINDS, snippet?.kind ?? 'command');
      const $body = el('textarea.code', { rows: 12, val: snippet?.body ?? '', spellcheck: 'false', wrap: 'off' });
      const dialog = modal({
        title: snippet ? 'Komutu düzenle' : 'Komut ekle',
        wide: true,
        body: [
          el('div.field-row', {}, field('Ad', $title, 'Boş bırakırsanız ilk satır görünür.'), field('Tür', $kind)),
          field('Metin', $body, 'Şifrelenmez. Parola geçen bağlantı cümlelerini Şifreler sekmesine kaydedin.'),
        ],
        extra: snippet && button('Komutu sil', {
          variant: 'danger', icon: 'trash', click: async () => {
            const accepted = await confirm({
              title: 'Komut silinsin mi?', text: `"${snippet.title}" silinir. Yalnızca yedekten geri getirilebilir.`, submit: 'Komutu sil',
            });
            if (!accepted) return;
            dialog.close();
            ws.repo.deleteSnippet(snippet.id);
            draw();
            await ws.save();
          },
        }),
        submit: 'Kaydet',
        onSubmit: async () => {
          // Sondaki satır sonu kalırsa komut, terminale yapıştırılır yapıştırılmaz çalışır.
          const body = $body.val().replace(/^(\s*\n)+/, '').trimEnd();
          if (!body) throw new WN.UserError('Komutu ya da sorguyu yazın.');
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

  WN.snippets = { card, iconOf };
})(window.WN);
