/* Not şablonları: bütün projelerde aynı, kullanıcının değiştirebildiği kalıplar. */
(function (WN) {
  'use strict';

  const { t } = WN;
  const { el, button, iconButton, field, records, modal, confirm } = WN.ui;

  /** Şablondaki {tarih} ve {proje} alanlarını doldurur; şablon hangi dilde yazılmış olursa olsun. */
  function fill(text, project) {
    return text.replace(/\{(?:tarih|date)\}/gi, () => WN.formatLongDay(new Date())).replace(/\{(?:proje|project)\}/gi, () => project.name);
  }

  /** Şablon listesi. onPick({ title, body }) doldurulmuş metinle çağrılır. */
  function pick(ws, project, onPick) {
    const $host = el('div');

    function draw() {
      const templates = ws.repo.templates();
      $host.empty().append(templates.length
        ? records(templates.map((template) => {
          const title = fill(template.title, project);
          const body = fill(template.body, project);
          return {
            title, detail: body.slice(0, 140).replace(/\s+/g, ' ') || t('Yalnızca başlık'), hint: body,
            click: () => { dialog.close(); onPick({ title, body }); },
            action: iconButton(t('Şablonu düzenle: {title}', { title }), 'edit', () => edit(ws, template, draw)),
          };
        }))
        : el('p.hint', { text: t('Şablon yok. "Şablon ekle" ile kendi kalıbınızı oluşturun.') }));
    }

    const dialog = modal({
      title: t('Şablondan yeni not'), body: $host, bodyClass: 'template-list', cancel: t('Kapat'),
      extra: button(t('Şablon ekle'), { icon: 'plus', click: () => edit(ws, {}, draw) }),
    });
    draw();
    $host.find('.record').first().trigger('focus');
  }

  /** template.id yoksa yeni şablon ekler; başlık ve metin dolu gelebilir. onDone, kayıt ya da silmeden sonra pencere kapanınca çağrılır. */
  function edit(ws, template, onDone) {
    const $title = el('input', { type: 'text', val: template.title ?? '', maxlength: 200 });
    const $body = el('textarea', { rows: 12, val: template.body ?? '', spellcheck: 'false' });
    let changed = false;
    WN.checklist.attach($body[0]);
    const dialog = modal({
      title: template.id ? t('Şablonu düzenle') : t('Şablon ekle'),
      body: [
        field(t('Başlık'), $title, t('{tarih} bugünün tarihiyle, {proje} projenin adıyla dolar; metinde de kullanabilirsiniz.')),
        field(t('Metin'), $body, t('Satır başına [] ve boşluk yazarsanız onay kutusu olur.')),
      ],
      extra: template.id && button(t('Şablonu sil'), {
        variant: 'danger', icon: 'trash', click: async () => {
          const accepted = await confirm({
            title: t('Şablon silinsin mi?'), text: t('"{title}" şablonu silinir. Bu şablonla açılmış notlar kalır.', { title: template.title }), submit: t('Şablonu sil'),
          });
          if (!accepted) return;
          ws.repo.deleteTemplate(template.id);
          changed = true;
          dialog.close();
          await ws.save();
        },
      }),
      submit: t('Kaydet'),
      onSubmit: async () => {
        const title = $title.val().trim();
        if (!title) throw new WN.UserError(t('Şablonun başlığını yazın.'));
        ws.repo.saveTemplate({ id: template.id, title, body: $body.val() });
        changed = true;
        await ws.save();
      },
      onClose: () => { if (changed) onDone(); },
    });
  }

  WN.templates = { pick, edit };
})(window.WN);
