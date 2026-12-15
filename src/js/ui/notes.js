/* Notlar sekmesi: solda liste, sağda düzenleyici. */
(function (WN) {
  'use strict';

  const { el, icon, button, iconButton, empty, confirm, reportError, toast } = WN.ui;

  function render($host, { ws, project, options, guard, isCurrent, recount }) {
    let notes = ws.repo.notes(project.id);
    let draft = null;
    const $list = el('div.note-list');
    const $editor = el('div.note-editor');
    $host.addClass('notes').append($list, $editor);

    const blank = () => ({ id: null, project_id: project.id, title: '', body: '', pinned: 0 });

    function renderList() {
      recount();
      $list.empty().append(
        el('div.pane-head', {}, el('h2', { text: notes.length ? `${notes.length} not` : 'Notlar' }), el('span.spacer'),
          button('Yeni not', { icon: 'plus', click: () => leaveThen(() => edit(blank())) })),
        el('ul', {}, notes.map((note) => el('li', {}, el('button.note-item', {
          type: 'button', 'aria-current': note.id === draft?.id ? 'true' : null,
          on: { click: () => leaveThen(() => edit(note)) },
        },
        el('span.note-title', {}, el('strong', { text: note.title }), !!note.pinned && icon('pin')),
        el('span.note-snippet', { text: note.body.slice(0, 140).replace(/\s+/g, ' ') }),
        el('small', { text: WN.formatRelative(note.updated_at), title: WN.formatDate(note.updated_at) }))))));
    }

    /** Aynı sekmede başka nota geçerken de kaydedilmemiş değişikliği sorar. */
    async function leaveThen(next) {
      if (!draft?.isDirty()) { next(); return; }
      const save = await confirm({
        title: 'Değişiklikler kaydedilsin mi?',
        text: 'Açık notta kaydedilmemiş değişiklikler var. Vazgeçerseniz notta kalırsınız.',
        submit: 'Kaydet ve geç', variant: 'primary',
      });
      if (!save || !isCurrent()) return;
      try {
        await draft.save();
        next();
      } catch (error) {
        reportError(error);
      }
    }

    function edit(note) {
      const $title = el('input.note-title-input', { type: 'text', val: note.title, placeholder: 'Başlık', 'aria-label': 'Not başlığı', maxlength: 200 });
      const $body = el('textarea.note-body', { val: note.body, placeholder: 'Notunuzu yazın', 'aria-label': 'Not metni', spellcheck: 'false' });
      const $save = button('Kaydet', { variant: 'primary', title: 'Ctrl+S', click: () => save().catch(reportError) });
      let saved = { title: note.title, body: note.body };
      let pinned = !!note.pinned;

      const $meta = el('p.note-meta');
      const isDirty = () => $title.val() !== saved.title || $body.val() !== saved.body;

      function update() {
        const dirty = isDirty();
        $save.prop('disabled', !dirty);
        $meta.toggleClass('dirty', dirty)
          .text(dirty ? 'Kaydedilmemiş değişiklikler var' : note.id ? `Son düzenleme: ${WN.formatRelative(note.updated_at)}` : 'Yeni not')
          .attr('title', note.id ? `Oluşturuldu: ${WN.formatDate(note.created_at)}` : null);
      }

      async function save() {
        const body = $body.val();
        const firstLine = body.split('\n').map((line) => line.trim()).find(Boolean) ?? '';
        const title = $title.val().trim() || firstLine.slice(0, 80);
        if (!title) throw new WN.UserError('Boş not kaydedilemez. Bir başlık ya da metin yazın.');
        $title.val(title);
        note = { ...note, title, body, pinned };
        note.id = ws.repo.saveNote(note);
        saved = { title, body };
        draft.id = note.id;
        notes = ws.repo.notes(project.id);
        note = notes.find((row) => row.id === note.id);
        if (isCurrent()) { renderList(); renderActions(); update(); }
        await ws.save();
      }

      async function togglePin() {
        pinned = !pinned;
        ws.repo.saveNote({ ...note, title: saved.title, body: saved.body, pinned });
        notes = ws.repo.notes(project.id);
        note = notes.find((row) => row.id === note.id);
        renderList();
        renderActions();
        update();
        await ws.save();
      }

      async function remove() {
        const accepted = await confirm({
          title: 'Not silinsin mi?', text: `"${saved.title}" notu silinir. Yalnızca yedekten geri getirilebilir.`, submit: 'Notu sil',
        });
        if (!accepted) return;
        ws.repo.deleteNote(note.id);
        notes = ws.repo.notes(project.id);
        openFirst();
        await ws.save();
      }

      const $actions = el('div.note-actions');
      function renderActions() {
        $actions.empty().append(
          note.id && iconButton(pinned ? 'Sabitlemeyi kaldır' : 'Başa sabitle', 'pin', togglePin, { 'aria-pressed': String(pinned) }),
          note.id && iconButton('Notu sil', 'trash', remove));
      }

      draft = { id: note.id, isDirty, save };
      guard({ dirty: isDirty, save });
      $title.add($body).on('input', update);
      $editor.empty().append(
        el('div.note-head', {}, $title, $actions, $save),
        $meta,
        $body,
        el('p.hint.note-foot', {}, icon('info'), 'Notlar şifrelenmez. Parolaları Şifreler sekmesine kaydedin.'));
      renderActions();
      renderList();
      update();
      if (!note.id) $title.trigger('focus');
    }

    function openFirst() {
      if (notes.length) { edit(notes[0]); return; }
      draft = null;
      guard(null);
      renderList();
      $editor.empty().append(empty('note', 'Bu projede henüz not yok', 'Toplantı kararları, sunucu adları, yapılacaklar: projeyle ilgili ne varsa buraya yazın.',
        button('İlk notu yaz', { variant: 'primary', click: () => edit(blank()) })));
    }

    const requested = notes.find((note) => note.id === options.noteId);
    if (options.create) edit(blank());
    else if (requested) edit(requested);
    else openFirst();
  }

  /** Dosyalar sekmesinden metin dosyasını nota kopyalar; dosya yerinde kalır. */
  async function importText(ws, project, title, body) {
    const noteId = ws.repo.saveNote({ project_id: project.id, title, body, pinned: 0 });
    await ws.save();
    await WN.shell.open(project.id, 'notes', { noteId });
    toast('Dosya içeriği nota kopyalandı. Özgün dosya yerinde duruyor.');
  }

  WN.views.notes = { render, importText };
})(window.WN);
