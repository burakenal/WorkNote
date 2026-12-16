/* Proje özeti: üstte kullanıcının sıraladığı linkler, ortamlar, komutlar ve kaynak kod, altında projenin açık işleri, notları, bilgi kayıtları ve dosyaları. */
(function (WN) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, iconButton, field, records, cardHead, fileIcon, modal, confirm, reportError } = WN.ui;

  const ROWS = 6;
  const DRAG_START = 6; // px; daha kısa hareket tıklama sayılır

  function render($host, context) {
    const { ws, project } = context;
    const go = (tab, options) => WN.shell.open(project.id, tab, options);
    const notes = ws.repo.notes(project.id);
    const secrets = ws.repo.secrets(project.id);
    const tasks = ws.repo.tasks(project.id).filter((task) => task.status !== 'done');

    $host.addClass('overview').append(
      linkCard(ws, project),
      project.folder !== '' && WN.environments.card(context),
      WN.snippets.card(context),
      WN.source.card(context),
      el('div.overview-grid', {}, el('div.overview-column', {},
        card({
          title: t('İşler'),
          action: iconButton(t('Yeni iş'), 'plus', () => WN.shell.newTask()),
          rows: tasks.map((task) => ({
            dot: WN.tasks.statusOf(task.status)[2], title: task.title, when: task.due && WN.formatDue(task.due), late: WN.tasks.isLate(task),
            detail: [WN.tasks.statusOf(task.status)[1], task.status === 'waiting' && task.waiting_for].filter(Boolean).join(' · '),
            click: () => go('tasks', { taskId: task.id }),
          })),
          more: tasks.length > ROWS && t('Tümünü göster ({count})', { count: tasks.length }),
          showMore: () => go('tasks'),
          empty: t('Bu projede açık iş yok.'),
        }),
        card({
          title: t('Notlar'),
          action: iconButton(t('Yeni not'), 'plus', () => go('notes', { create: true })),
          rows: notes.map((note) => ({
            title: note.title, detail: note.body.slice(0, 140).replace(/\s+/g, ' '), at: note.updated_at,
            click: () => go('notes', { noteId: note.id }),
          })),
          more: notes.length > ROWS && t('Tümünü göster ({count})', { count: notes.length }),
          showMore: () => go('notes'),
          empty: t('Bu projede henüz not yok.'),
        })), el('div.overview-column', {},
        card({
          title: t('Bilgiler'),
          rows: secrets.map((row) => ({
            title: row.title, detail: [WN.views.secrets.kindOf(row.kind)[1], row.url].filter(Boolean).join(' · '), click: () => go('secrets', { secretId: row.id }),
          })),
          more: secrets.length > ROWS && t('Tümünü göster ({count})', { count: secrets.length }),
          showMore: () => go('secrets'),
          empty: t('Bu projede kayıtlı bilgi yok.'),
        }),
        fileCard(context, go))));
    $host.find('.highlight')[0]?.scrollIntoView({ block: 'nearest' });
  }

  function card({ title, hint, action, rows, more, showMore, empty }) {
    return el('section.card', {},
      cardHead(title, hint && el('small', { text: hint }), el('span.spacer'), action),
      rows.length ? records(rows.slice(0, ROWS)) : el('p.card-empty', { text: empty }),
      more && el('footer.card-foot', {}, el('button.link', { type: 'button', text: more, on: { click: showMore } })));
  }

  /** Alt klasörler gezilmez; tarih dosyanın kendisinden okunduğu için büyük projelerde uzun sürerdi. */
  function fileCard({ ws, project, isCurrent }, go) {
    const options = { title: t('Dosyalar'), showMore: () => go('files') };
    const $card = card({ ...options, rows: [], empty: t('Klasör okunuyor…') });
    WN.views.files.entries(ws, project, []).then((entries) => {
      if (!isCurrent()) return;
      const files = entries.filter((entry) => entry.kind === 'file').sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0));
      $card.replaceWith(card({
        ...options,
        hint: files.length > 1 && t('en son değişen üstte'),
        rows: files.map(({ name, size, modified }) => ({
          icon: fileIcon(name), title: name, detail: size === undefined ? '' : WN.formatSize(size), at: modified, click: () => go('files', { path: name }),
        })),
        more: (files.length > ROWS || entries.length > files.length) && t('Klasörü aç'),
        empty: entries.length ? t('Dosyalar alt klasörlerde.') : t('Klasör boş.'),
      }));
    }).catch((error) => { $card.find('.card-empty').text(WN.errorText(error)); });
    return $card;
  }

  // ---- Linkler
  /** Projenin bilgi kayıtlarında ve notlarında geçen, henüz link olarak eklenmemiş adresler. */
  function foundAddresses(ws, project, links) {
    const seen = new Set(links.map((link) => link.url));
    const all = [
      ...ws.repo.secrets(project.id).map((row) => ({ title: row.title, url: WN.safeUrl(row.url), source: t('Bilgiler') })),
      ...ws.repo.notes(project.id).flatMap((note) => WN.findUrls(note.body).map((found) => ({ ...found, source: t('Not: {title}', { title: note.title }) }))),
    ];
    return all.filter(({ url }) => url && !seen.has(url) && seen.add(url)).map((row) => ({ ...row, title: row.title || WN.shortUrl(row.url) }));
  }

  function linkCard(ws, project) {
    const $card = el('section.card.links', { 'aria-label': t('Linkler') });

    /** Kaydı bellekte değiştirir, kartı yeniler, diske yazar. */
    async function apply(change) {
      change();
      draw();
      await ws.save();
    }

    function draw() {
      const links = ws.repo.links(project.id);
      const found = foundAddresses(ws, project, links);
      $card.toggleClass('slim', !links.length).empty().append(
        cardHead(t('Linkler'),
          links.length > 1 && el('small', { text: t('sıralamak için sürükleyin') }),
          el('span.spacer'),
          found.length > 0 && button(t('Kayıtlardan seç ({count})', { count: found.length }), {
            small: true, title: t('Bilgi kayıtlarında ve notlarda geçen adresler'), click: () => pick(found),
          }),
          button(t('Link ekle'), { small: true, variant: links.length ? '' : 'primary', click: () => edit(null) })),
        links.length ? sortable(el('ul.quick-links', {}, links.map(item)), (ids) => {
          ws.repo.orderLinks(ids);
          ws.save();
        }) : el('p.card-empty', { text: t('Sık açtığınız adresleri ekleyin: kod deposu, iş takibi, belgeler. Proje açılınca burada, istediğiniz sırada dururlar.') }));
    }

    function item(link) {
      return el('li', { 'data-id': link.id },
        el('a', { href: link.url, target: '_blank', rel: 'noopener noreferrer', draggable: 'false', title: `${link.title}\n${link.url}` },
          el('span.quick-link-text', {}, el('strong', { text: link.title }), el('small', { text: WN.shortUrl(link.url) }))),
        el('div.quick-link-actions', {},
          iconButton(t('Linki düzenle'), 'edit', () => edit(link)),
          el('button.icon-btn.grip', { type: 'button', title: t('Sürükleyin ya da ok tuşlarıyla taşıyın'), 'data-name': link.title }, icon('grip'))));
    }

    function edit(link) {
      const $url = el('input', { type: 'text', inputmode: 'url', val: link?.url ?? '', autocomplete: 'off', spellcheck: 'false' });
      const $title = el('input', { type: 'text', val: link?.title ?? '', maxlength: 120 });
      const dialog = modal({
        title: link ? t('Linki düzenle') : t('Link ekle'),
        body: [field(t('Adres'), $url), field(t('Başlık'), $title, t('Boş bırakırsanız adresin kendisi görünür.'))],
        extra: link && button(t('Linki sil'), {
          variant: 'danger', icon: 'trash', click: async () => {
            const accepted = await confirm({
              title: t('Link silinsin mi?'), text: t('"{title}" linki silinir. Yalnızca yedekten geri getirilebilir.', { title: link.title }), submit: t('Linki sil'),
            });
            if (!accepted) return;
            dialog.close();
            apply(() => ws.repo.deleteLink(link.id)).catch(reportError);
          },
        }),
        submit: t('Kaydet'),
        onSubmit: async () => {
          const url = WN.typedUrl($url.val());
          if (!url) throw new WN.UserError(t('Geçerli bir web adresi yazın. Örnek: https://portal.ornek.com'));
          const values = { url, title: $title.val().trim() || WN.shortUrl(url) };
          await apply(() => (link ? ws.repo.updateLink(link.id, values) : ws.repo.addLinks(project.id, [values])));
        },
      });
    }

    function pick(found) {
      const rows = found.map((row) => {
        const $input = el('input.form-check-input', { type: 'checkbox' });
        return {
          ...row, $input,
          $node: el('li', {}, el('label.form-check', {}, $input,
            el('span', {}, el('strong', { text: row.title }), el('small', { text: `${WN.shortUrl(row.url)} · ${row.source}` })))),
        };
      });
      const $all = el('input.form-check-input', { type: 'checkbox' });
      const sync = () => {
        const count = rows.filter(({ $input }) => $input.prop('checked')).length;
        $all.prop({ checked: count === rows.length, indeterminate: count > 0 && count < rows.length });
      };
      $all.on('change', () => rows.forEach(({ $input }) => $input.prop('checked', $all.prop('checked'))));
      modal({
        title: t('Kayıtlardaki adresler'),
        body: [
          el('p.hint', { text: t('Bilgi kayıtlarında ve notlarda geçen adresler. Seçtikleriniz linklere kopyalanır, kayıtlar değişmez.') }),
          rows.length > 1 && el('label.form-check', {}, $all, el('strong', { text: t('Tümünü seç') })),
          el('ul.pick-list', { on: { change: sync } }, rows.map(({ $node }) => $node)),
        ],
        submit: t('Seçilenleri ekle'),
        onSubmit: async () => {
          const chosen = rows.filter(({ $input }) => $input.prop('checked'));
          if (!chosen.length) throw new WN.UserError(t('En az bir adres seçin.'));
          await apply(() => ws.repo.addLinks(project.id, chosen));
        },
      });
    }

    draw();
    return $card;
  }

  /**
   * Öğeler fareyle her yerinden, dokunmatik ekranda tutamaçtan sürüklenir; tutamaç odaktayken ok tuşları da taşır.
   * Esc sürüklemeyi geri alır. onChange yalnızca sıra gerçekten değişince, yeni kimlik sırasıyla çağrılır.
   */
  function sortable($list, onChange) {
    const list = $list[0];
    const items = () => [...list.children];
    const order = () => items().map((item) => item.dataset.id);

    function label() {
      items().forEach((item, index, { length }) => {
        const grip = item.querySelector('.grip');
        grip.setAttribute('aria-label', t('{name}: sırasını değiştir ({position}/{count})', { name: grip.dataset.name, position: index + 1, count: length }));
      });
    }

    function move(item, index) {
      list.insertBefore(item, items().filter((other) => other !== item)[index] ?? null);
      label();
    }

    $list.on('keydown', '.grip', (event) => {
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const item = event.currentTarget.closest('li');
      const index = items().indexOf(item) + step;
      if (index < 0 || index >= items().length) return;
      move(item, index);
      event.currentTarget.focus(); // taşınan öğe odağı yitirir
      onChange(order());
    });

    $list.on('pointerdown', ({ originalEvent: down, target }) => {
      const item = target.closest('li');
      const onGrip = !!target.closest('.grip');
      if (!item || down.button !== 0 || (!onGrip && (down.pointerType !== 'mouse' || target.closest('button')))) return;
      const before = order();
      const start = items().indexOf(item);
      const listeners = new AbortController();
      const on = (type, handler) => document.addEventListener(type, handler, { signal: listeners.signal });
      let state = 'waiting'; // waiting → dragging → (Esc) cancelled

      function finish() {
        listeners.abort();
        if (state === 'waiting') return;
        item.classList.remove('dragging');
        // Bırakınca gelen tıklama linki açmasın.
        const swallow = (event) => { event.preventDefault(); event.stopPropagation(); };
        document.addEventListener('click', swallow, { capture: true });
        setTimeout(() => document.removeEventListener('click', swallow, { capture: true }));
        if (order().join() !== before.join()) onChange(order());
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
        const over = items().find((other) => other !== item && other.contains(document.elementFromPoint(event.clientX, event.clientY)));
        if (over) move(item, items().indexOf(over));
      });
      on('pointerup', finish);
      on('pointercancel', () => { cancel(); finish(); });
      on('keydown', (event) => { if (event.key === 'Escape') cancel(); });
    });

    label();
    return $list;
  }

  WN.views.overview = { render };
})(window.WN);
