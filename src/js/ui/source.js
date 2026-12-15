/*
 * Projenin kaynak klasörü: proje penceresindeki seçim ve proje özetindeki Kaynak kod kartı.
 * Klasör seçilmeden hiçbir yer okunmaz; proje klasörü kaynak sayılmaz.
 */
(function (WN, $) {
  'use strict';

  const { el, icon, button, reportError } = WN.ui;

  const pick = () => WN.files.pickDirectory({ id: 'worknote-source', mode: 'read' });

  /** Seçim alanı. save(projectId) yalnızca seçim değiştiyse yazar; yeni projede kimlik ancak kayıttan sonra bellidir. */
  function field(projectId = null) {
    let saved = null;
    let value = null;
    const $row = el('div.source-field', { role: 'group', 'aria-label': 'Kaynak klasörü' });

    function draw() {
      $row.empty().append(
        el(`span.source-name${value ? '' : '.none'}`, {}, icon('folder'), el('span', { text: value?.name ?? 'Seçilmedi' })),
        button(value ? 'Değiştir' : 'Klasör seç', {
          click: () => pick().then((handle) => { if (handle) { value = handle; draw(); } }).catch(reportError),
        }),
        value && button('Kaldır', { click: () => { value = null; draw(); } }));
    }

    draw();
    if (projectId) {
      WN.sources.all().then((sources) => {
        saved = sources.get(projectId) ?? null;
        value ??= saved;
        draw();
      }).catch(reportError);
    }
    return {
      $node: el('div.field', {}, el('span.form-label', { text: 'Kaynak klasörü' }), $row,
        el('p.form-text', { text: 'Kaynak kodun bu bilgisayardaki yeri; her yerde olabilir. Yalnızca git geçmişi okunur. Seçim bu tarayıcıda kalır, çalışma alanıyla taşınmaz.' })),
      async save(id) {
        if (value === saved) return;
        await (value ? WN.sources.set(id, value) : WN.sources.clear(id));
      },
    };
  }

  /** Proje özetindeki kart: seçilmiş klasördeki depoların etkin dalı ve burada yapılan son commit. */
  function card({ ws, project, isCurrent }) {
    const $card = el('section.card.source', { 'aria-label': 'Kaynak kod' });
    let shown = null;

    const choose = () => pick().then(async (handle) => {
      if (!handle) return;
      await WN.sources.set(project.id, handle);
      await load();
    }).catch(reportError);

    async function read() {
      const source = await ws.repositories(project.id);
      if (!source) return { state: 'none' };
      if (!source.allowed) return { state: 'waiting', folder: source.handle.name, handle: source.handle };
      const repositories = await Promise.all(source.found.map(async ({ name, git }) => ({
        name, branch: await WN.git.branch(git), last: (await WN.git.commits(git)).at(-1) ?? null,
      })));
      return { state: 'ready', folder: source.handle.name, repositories: repositories.sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0)) };
    }

    async function load() {
      const result = await read().catch((error) => ({ state: 'failed', text: WN.errorText(error) }));
      const signature = JSON.stringify(result);
      // Aynı bilgi yeniden çizilmez: pencereye dönerken basılan düğme tıklamanın ortasında değişmesin.
      if (!isCurrent() || signature === shown) return;
      shown = signature;
      draw(result);
    }

    function draw({ state, folder, handle, repositories = [], text }) {
      $card.prop('hidden', false);
      const message = {
        loading: 'Okunuyor…',
        none: 'Seçilmedi. Etkin dalı burada, commit\'leri Günlük\'te görmek için kaynak kodun klasörünü seçin.',
        waiting: 'Tarayıcı bu klasör için yeniden izin istiyor.',
        ready: 'Bu klasörde ve bir alt düzeyinde git deposu bulunamadı. Deponun kendi klasörünü seçin.',
        failed: text,
      }[state];
      $card.toggleClass('slim', !repositories.length).empty().append(
        el('header.card-head', {},
          el('h2', { text: 'Kaynak kod' }),
          folder && el('small', { text: folder }),
          el('span.spacer'),
          state === 'waiting' && button('İzin ver', { small: true, click: () => WN.files.ensurePermission(handle, 'read').then(load).catch(reportError) }),
          state !== 'loading' && button(state === 'none' ? 'Kaynak klasörü seç' : 'Klasörü değiştir', { small: true, icon: 'folder', click: choose })),
        repositories.length ? el('ul.repositories', {}, repositories.map(({ name, branch, last }) => el('li', {},
          icon('branch'), el('strong', { text: branch || 'dal yok', title: 'Etkin dal' }), name && el('span.repository', { text: name }),
          el('span.last-commit', { text: last?.title ?? 'Bu kopyada commit yapılmamış', title: last && 'Bu kopyada yapılan son commit' }),
          last && el('small', { text: WN.formatRelative(last.at), title: WN.formatDate(last.at) }))))
          : el('p.card-empty', { text: message }));
    }

    // Genel'in çoğu zaman kaynak kodu yoktur; seçimi Düzenle penceresinden yapılır, yapıldıysa kart görünür.
    draw({ state: 'loading' });
    if (project.folder === '') {
      shown = JSON.stringify({ state: 'none' });
      $card.prop('hidden', true);
    }
    load();
    $(document).off('wn:focus.source').on('wn:focus.source', () => {
      if (isCurrent()) load();
      else $(document).off('wn:focus.source');
    });
    return $card;
  }

  WN.source = { field, card };
})(window.WN, window.jQuery);
