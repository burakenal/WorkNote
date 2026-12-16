/* Notlar sekmesi: solda liste, sağda düzenleyici. Dar alanda biri görünür; .detail düzenleyicinin açık olduğunu söyler (app.css). */
(function (WN) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, iconButton, empty, confirm, reportError, toast } = WN.ui;

  /** "3/5": işaretli ve toplam onay kutusu; kutu yoksa boş. */
  function progressText(text) {
    const { done, total } = WN.checklist.progress(text);
    return total ? `${done}/${total}` : '';
  }

  function render($host, { ws, project, options, guard, isCurrent, recount }) {
    let notes = ws.repo.notes(project.id);
    let draft = null;
    const $list = el('div.note-list');
    const $editor = el('div.note-editor');
    $host.addClass('notes').append($list, $editor);

    const blank = (content) => ({ id: null, project_id: project.id, title: '', body: '', pinned: 0, ...content });
    const fromTemplate = () => leaveThen(() => WN.templates.pick(ws, project, (content) => edit(blank(content))));

    function renderList() {
      const focused = $list[0].contains(document.activeElement);
      recount();
      $list.empty().append(
        el('div.pane-head', {}, el('h2', { text: notes.length ? t('{count} not', { count: notes.length }) : t('Notlar') }), el('span.spacer'),
          iconButton(t('Şablondan yeni not'), 'template', fromTemplate),
          button(t('Yeni not'), { icon: 'plus', click: () => leaveThen(() => edit(blank())) })),
        el('ul', {}, notes.map((note) => el('li', {}, el('button.note-item', {
          type: 'button', 'aria-current': note.id === draft?.id ? 'true' : null,
          on: { click: () => { if (note.id === draft?.id) $host.addClass('detail'); else leaveThen(() => edit(note)); } },
        },
        el('span.note-title', {}, el('strong', { text: note.title }), !!note.pinned && icon('pin')),
        el('span.note-snippet', { text: note.body.slice(0, 140).replace(/\s+/g, ' ') }),
        el('small', { text: [WN.formatRelative(note.updated_at), progressText(note.body)].filter(Boolean).join(' · '), title: WN.formatDate(note.updated_at) }))))));
      if (focused) $list.find('[aria-current]').trigger('focus');
    }

    /** Dar alanda düzenleyiciden listeye döner. Kaydedilmemiş not listede görünmeyeceği için önce sorulur. */
    function backToList() {
      leaveThen(() => {
        if (!notes.length) { openFirst(); return; }
        $host.removeClass('detail');
        $list.find('[aria-current], .btn').last().trigger('focus');
      });
    }

    /** Aynı sekmede başka nota geçerken de kaydedilmemiş değişikliği sorar. */
    async function leaveThen(next) {
      if (!draft?.isDirty()) { next(); return; }
      const save = await confirm({
        title: t('Değişiklikler kaydedilsin mi?'),
        text: t('Açık notta kaydedilmemiş değişiklikler var. Vazgeçerseniz notta kalırsınız.'),
        submit: t('Kaydet ve geç'), variant: 'primary',
      });
      if (!save || !isCurrent()) return;
      try {
        await draft.save();
        next();
      } catch (error) {
        reportError(error);
      }
    }

    /** inList: dar alanda liste görünür kalır; not yalnızca geniş alandaki boşluğu doldurmak için açılmıştır. */
    function edit(note, inList = false) {
      const $title = el('input.note-title-input', { type: 'text', val: note.title, placeholder: t('Başlık'), 'aria-label': t('Not başlığı'), maxlength: 200 });
      const $body = el('textarea.note-body', { val: note.body, placeholder: t('Notunuzu yazın'), 'aria-label': t('Not metni'), spellcheck: 'false' });
      const $save = button(t('Kaydet'), { variant: 'primary', title: 'Ctrl+S', click: () => save().catch(reportError) });
      let saved = { title: note.title, body: note.body };
      let pinned = !!note.pinned;

      const $meta = el('p.note-meta');
      const $progress = el('span.note-progress', { title: t('İşaretli onay kutuları') });
      const $links = el('nav.note-links', { 'aria-label': t('Nottaki linkler') });
      let shownLinks = null;
      const isDirty = () => $title.val() !== saved.title || $body.val() !== saved.body;
      // Şablondan açılmış not değiştirilmeden de kaydedilebilir; dokunulmadan çıkılırsa sorulmaz.
      const canSave = () => isDirty() || (!note.id && !!$body.val().trim());

      function update() {
        const dirty = isDirty();
        $save.prop('disabled', !canSave());
        $progress.text(progressText($body.val()));
        $meta.toggleClass('dirty', dirty)
          .text(dirty ? t('Kaydedilmemiş değişiklikler var') : note.id ? t('Son düzenleme: {date}', { date: WN.formatRelative(note.updated_at) }) : t('Yeni not'))
          .attr('title', note.id ? t('Oluşturuldu: {date}', { date: WN.formatDate(note.created_at) }) : null);
        renderLinks();
      }

      /** Metin kutusundaki adres tıklanamaz; nottaki adresler altta link olarak durur. */
      function renderLinks() {
        const links = [...Map.groupBy(WN.findUrls($body.val()), (link) => link.url).values()].map(([first]) => first);
        const signature = JSON.stringify(links);
        if (signature === shownLinks) return;
        shownLinks = signature;
        $links.prop('hidden', !links.length).empty().append(links.map(({ title, url }) =>
          el('a.note-link', { href: url, target: '_blank', rel: 'noopener noreferrer', title: url }, icon('external'), el('span', { text: title || WN.shortUrl(url) }))));
      }

      async function save() {
        const body = $body.val();
        const firstLine = body.split('\n').map((line) => line.trim()).find(Boolean) ?? '';
        const title = $title.val().trim() || firstLine.slice(0, 80);
        if (!title) throw new WN.UserError(t('Boş not kaydedilemez. Bir başlık ya da metin yazın.'));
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
          title: t('Not silinsin mi?'), text: t('"{title}" notu silinir. Yalnızca yedekten geri getirilebilir.', { title: saved.title }), submit: t('Notu sil'),
        });
        if (!accepted) return;
        ws.repo.deleteNote(note.id);
        notes = ws.repo.notes(project.id);
        openFirst();
        await ws.save();
      }

      /** Kaydedilmiş notta yalnızca kutu işaretlendiyse ayrıca Kaydet'e basmak gerekmez. */
      function mark(tick) {
        const clean = note.id && !isDirty();
        tick();
        if (clean) save().catch(reportError);
      }

      /** Şablon her seferinde baştan başlar: kutular boşaltılır, başlıktaki tarih yeniden dolacak alana döner. */
      function saveAsTemplate() {
        const title = $title.val().trim().replaceAll(WN.formatLongDay(note.created_at ?? new Date()), t('{tarih}'));
        const body = $body.val().replace(/^(\s*)☑/gm, '$1☐');
        WN.templates.edit(ws, { title, body }, () => toast(t('Şablon kaydedildi. Yeni not düğmesinin yanından açabilirsiniz.')));
      }

      const $actions = el('div.note-actions');
      function renderActions() {
        $actions.empty().append(
          note.id && iconButton(pinned ? t('Sabitlemeyi kaldır') : t('Başa sabitle'), 'pin', togglePin, { 'aria-pressed': String(pinned) }),
          note.id && iconButton(t('Notu sil'), 'trash', remove));
      }

      draft = { id: note.id, isDirty, save };
      guard({ dirty: isDirty, canSave, save });
      $title.add($body).on('input', update);
      WN.checklist.attach($body[0], mark);
      $editor.empty().append(
        el('div.note-head', {}, iconButton(t('Not listesine dön'), 'previous', backToList).addClass('pane-back'), $title, $actions, $save),
        el('div.note-bar', {}, $meta, $progress, el('span.spacer'),
          button(t('Onay kutusu'), { small: true, title: t('Satıra onay kutusu koyar ya da kaldırır. Kutuya tıklamak ya da Ctrl+Enter işaretler.'), click: () => WN.checklist.toggleLines($body[0]) }),
          iconButton(t('Şablon olarak kaydet'), 'template-add', saveAsTemplate)),
        $body,
        $links,
        el('p.hint.note-foot', { text: t('Notlar şifrelenmez. Parolaları Bilgiler sekmesine kaydedin.') }));
      renderActions();
      renderList();
      update();
      $host.toggleClass('detail', !inList);
      if (!note.id) $title.trigger('focus');
    }

    function openFirst() {
      if (notes.length) { edit(notes[0], true); return; }
      draft = null;
      guard(null);
      renderList();
      $host.addClass('detail');
      $editor.empty().append(empty('notes', t('Bu projede henüz not yok'), t('Toplantı kararları, sunucu adları, yapılacaklar: projeyle ilgili ne varsa buraya yazın.'),
        button(t('İlk notu yaz'), { variant: 'primary', click: () => edit(blank()) }),
        button(t('Şablondan başla'), { click: fromTemplate })));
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
    toast(t('Dosya içeriği nota kopyalandı. Özgün dosya yerinde duruyor.'));
  }

  WN.views.notes = { render, importText };
})(window.WN);
