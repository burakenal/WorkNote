/*
 * Projenin kaynak klasörü: proje penceresindeki seçim ve proje özetindeki Kaynak kod kartı.
 * Klasör seçilmeden hiçbir yer okunmaz; proje klasörü kaynak sayılmaz.
 */
(function (WN, $) {
  'use strict';

  const { el, icon, button, iconButton, field: formField, modal, copy, reportError } = WN.ui;

  const pick = () => WN.files.pickDirectory({ id: 'worknote-source', mode: 'read' });

  /** Dosya Gezgini'nden yapıştırılan yol: tırnakları ve sondaki ayraç atılır. Tam yol değilse null. */
  function cleanPath(value) {
    const path = value.trim().replace(/^"(.*)"$/, '$1').trim();
    if (!/^([a-z]:[\\/]|\\\\[^\\/]|\/)/i.test(path)) return null;
    const trimmed = path.startsWith('/') ? path : path.replaceAll('/', '\\');
    return trimmed.replace(/[\\/]+$/, '').replace(/^[a-z]:$/i, '$&\\');
  }

  const inside = (path, name) => `${path.replace(/[\\/]$/, '')}${path.startsWith('/') ? '/' : '\\'}${name}`;

  /** VS Code'un klasör açan adresi: vscode://file/C:/Projeler/Portal/ */
  function editorUrl(path) {
    const slashes = path.replaceAll('\\', '/').replace(/\/*$/, '/');
    return `vscode://file${slashes.startsWith('/') ? '' : '/'}${encodeURI(slashes).replace(/[#?]/g, encodeURIComponent)}`;
  }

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
      const path = await WN.sources.path(project.id);
      if (!source.allowed) return { state: 'waiting', folder: source.handle.name, handle: source.handle, path };
      const repositories = await Promise.all(source.found.map(async ({ name, git }) => ({
        name, branch: await WN.git.branch(git), last: (await WN.git.commits(git)).at(-1) ?? null,
      })));
      return { state: 'ready', folder: source.handle.name, path, repositories: repositories.sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0)) };
    }

    async function load() {
      const result = await read().catch((error) => ({ state: 'failed', text: WN.errorText(error) }));
      const signature = JSON.stringify(result);
      // Aynı bilgi yeniden çizilmez: pencereye dönerken basılan düğme tıklamanın ortasında değişmesin.
      if (!isCurrent() || signature === shown) return;
      shown = signature;
      draw(result);
    }

    /** Klasörün tam yolunu sorar; kaydedilince onSaved çağrılır. */
    function askPath({ folder, path }, submit, onSaved) {
      const $path = el('input', { type: 'text', val: path, placeholder: `C:\\Projeler\\${folder}`, autocomplete: 'off', spellcheck: 'false' });
      modal({
        title: 'Klasörün yolu',
        body: [
          el('p.hint', { text: `Tarayıcı, seçtiğiniz klasörün tam yolunu bildirmez. Dosya Gezgini'nde "${folder}" klasörüne sağ tıklayıp "Yol olarak kopyala" deyin ve buraya yapıştırın.` }),
          formField('Yol', $path, 'Yalnızca bu tarayıcıda kalır. Klasörü değiştirmedikçe yeniden sorulmaz.'),
        ],
        submit,
        onSubmit: async () => {
          const value = cleanPath($path.val());
          if (!value) throw new WN.UserError(`Klasörün tam yolunu yazın. Örnek: C:\\Projeler\\${folder}`);
          const last = value.split(/[\\/]/).at(-1);
          if (last && WN.fold(last) !== WN.fold(folder)) throw new WN.UserError(`Yol, seçtiğiniz "${folder}" klasörüyle bitmeli.`);
          await WN.sources.setPath(project.id, value);
          await load();
          onSaved?.();
        },
      });
    }

    /** VS Code'da açar: yol biliniyorsa bağlantı, bilinmiyorsa önce yolu soran düğme. name: klasörün içindeki depo. */
    function opener({ folder, path }, name = '') {
      const label = name ? `${name} deposunu VS Code'da aç` : "VS Code'da aç";
      const spec = name ? 'icon-btn' : 'btn.btn-light.btn-sm';
      const content = [icon('editor'), !name && label];
      if (path) {
        return el(`a.${spec}`, { href: editorUrl(name ? inside(path, name) : path), title: label, 'aria-label': label, 'data-repository': name }, content);
      }
      const openLink = () => $card.find('a[data-repository]').filter((_, link) => link.dataset.repository === name)[0]?.click();
      return el(`button.${spec}`, { type: 'button', title: label, 'aria-label': label, on: { click: () => askPath({ folder, path }, 'Kaydet ve aç', openLink) } }, content);
    }

    function draw({ state, folder, path, handle, repositories = [], text }) {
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
          path ? el('span.source-path', {},
            el('button.link', { type: 'button', text: path, title: 'Yolu düzenle', on: { click: () => askPath({ folder, path }, 'Kaydet') } }),
            iconButton('Yolu kopyala', 'copy', () => copy(path, 'Yol kopyalandı.')))
            : folder && el('small', { text: folder }),
          el('span.spacer'),
          state === 'waiting' && button('İzin ver', { small: true, click: () => WN.files.ensurePermission(handle, 'read').then(load).catch(reportError) }),
          folder && opener({ folder, path }),
          state !== 'loading' && button(state === 'none' ? 'Kaynak klasörü seç' : 'Klasörü değiştir', { small: true, icon: 'folder', click: choose })),
        repositories.length ? el('ul.repositories', {}, repositories.map(({ name, branch, last }) => el('li', {},
          icon('branch'), el('strong', { text: branch || 'dal yok', title: 'Etkin dal' }), name && el('span.repository', { text: name }),
          el('span.last-commit', { text: last?.title ?? 'Bu kopyada commit yapılmamış', title: last && 'Bu kopyada yapılan son commit' }),
          last && el('small', { text: WN.formatRelative(last.at), title: WN.formatDate(last.at) }),
          name && opener({ folder, path }, name))))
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
