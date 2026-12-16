/* Dosyalar sekmesi: proje klasöründe canlı gezinme ve önizleme. Dosyalara yalnızca okuma yapılır. Dar alanda liste ya da önizleme görünür (.detail, app.css). */
(function (WN) {
  'use strict';

  const { el, icon, button, iconButton, tile, hueOf, fileIcon, empty, copy, reportError } = WN.ui;
  const TEXT_LIMIT = 1024 * 1024;

  const baseOf = (project) => (project.folder ? [project.folder] : []);

  /** Klasörün ilk düzeyi: önce alt klasörler, sonra dosyalar. Genel'de yalnızca dosyalar; alt klasörler zaten projedir. */
  async function entries(ws, project, parts) {
    const directory = await WN.files.directoryAt(ws.root, [...baseOf(project), ...parts]);
    const handles = (await WN.files.list(directory))
      .filter((entry) => entry.name !== WN.Workspace.DATA_DIR && (project.folder || entry.kind === 'file'));
    return Promise.all(handles.map(async (entry) => {
      // Tek bir kilitli dosya klasörün tamamını gizlemesin.
      const file = entry.kind === 'file' ? await entry.getFile().catch(() => null) : null;
      return { name: entry.name, kind: entry.kind, size: file?.size, modified: file?.lastModified };
    }));
  }

  function render($host, { ws, project, options, isCurrent }) {
    $host.addClass('files hue-slate');
    const base = baseOf(project);
    const $browser = el('div.file-browser');
    const $preview = el('div.file-preview');
    $host.append($browser, $preview);
    let objectUrl = null;
    let request = 0;

    const requested = options.path?.split('/') ?? [];
    openFolder(requested.slice(0, -1)).then(() => {
      if (requested.length && isCurrent()) openFile(requested);
    });

    function release() {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }

    const back = () => iconButton('Dosya listesine dön', 'previous', () => {
      $host.removeClass('detail');
      $browser.find('[aria-current]').trigger('focus');
    }).addClass('pane-back');

    function hint() {
      release();
      $host.removeClass('detail');
      $preview.empty().append(empty('file-text', 'Dosya seçin', 'Metin, PDF ve görseller burada açılır. Diğer türler için yolu kopyalayabilirsiniz.'));
    }

    async function openFolder(parts) {
      hint();
      let rows;
      try {
        rows = await entries(ws, project, parts);
      } catch (error) {
        if (isCurrent()) $browser.empty().append(crumbs(parts), empty('alert', 'Klasör açılamadı', WN.errorText(error)));
        return;
      }
      if (!isCurrent()) return;
      const focused = $browser[0].contains(document.activeElement);
      $browser.empty().append(
        crumbs(parts),
        rows.length > 0 && el('div.file-columns', { 'aria-hidden': 'true' }, ['Ad', 'Boyut', 'Değiştirilme'].map((text) => el('span', { text }))),
        rows.length ? el('ul.file-list', {}, rows.map((row) => {
          const path = [...parts, row.name];
          const open = () => (row.kind === 'directory' ? openFolder(path) : openFile(path));
          const iconName = row.kind === 'directory' ? 'folder' : fileIcon(row.name);
          return el('li', {}, el('button.file-item', { type: 'button', 'data-path': path.join('/'), on: { click: open } },
            el(`span.file-name.hue-${hueOf(iconName)}`, {}, icon(iconName), el('span', { text: row.name })),
            row.size !== undefined && el('small.file-size', { text: WN.formatSize(row.size) }),
            row.modified && el('small.file-date', { text: WN.formatRelative(row.modified), title: WN.formatDate(row.modified) })));
        })) : empty('folder', 'Klasör boş', 'Bu klasörde dosya yok.'));
      if (focused) $browser.find('.file-item, .link').last().trigger('focus');
    }

    function crumbs(parts) {
      const label = project.folder || ws.root.name;
      return el('nav.crumbs', { 'aria-label': 'Klasör yolu' },
        [label, ...parts].map((name, index) => [
          index > 0 && icon('chevron'),
          el('button.link', { type: 'button', text: name, on: { click: () => openFolder(parts.slice(0, index)) } }),
        ]),
        el('span.spacer'), iconButton('Yolu kopyala', 'copy', () => copyPath(parts)));
    }

    function copyPath(parts) {
      const { path, absolute } = ws.fullPath(project, parts);
      copy(path, absolute ? 'Yol kopyalandı.' : 'Göreli yol kopyalandı. Tam yol için Ayarlar\'a klasörün tam yolunu yazın.');
    }

    async function openFile(parts) {
      request += 1;
      const ticket = request;
      const name = parts.at(-1);
      $browser.find('.file-item').each((_, node) => {
        if (node.dataset.path === parts.join('/')) node.setAttribute('aria-current', 'true');
        else node.removeAttribute('aria-current');
      });
      try {
        const file = await (await WN.files.fileAt(ws.root, [...base, ...parts])).getFile();
        const content = await preview(file);
        if (ticket !== request || !isCurrent()) return;
        release();
        $host.addClass('detail');
        $preview.empty().append(
          el('div.preview-head', {}, back(), tile(fileIcon(name)),
            el('div', {}, el('strong', { text: name }), el('small', { text: `${WN.formatSize(file.size)} · ${WN.formatDate(file.lastModified)}` })),
            el('span.spacer'),
            content.text !== undefined && !content.truncated && button('Nota aktar', {
              icon: 'note', click: () => WN.views.notes.importText(ws, project, name, content.text).catch(reportError),
            }),
            button('Yolu kopyala', { icon: 'copy', click: () => copyPath(parts) }),
            iconButton('Kopyasını indir', 'download', () => download(file))),
          content.build());
      } catch (error) {
        if (ticket === request && isCurrent()) {
          release();
          $host.addClass('detail');
          $preview.empty().append(el('div.preview-head', {}, back(), el('strong', { text: name })), empty('alert', 'Dosya açılamadı', WN.errorText(error)));
        }
      }
    }

    async function preview(file) {
      const kind = WN.files.previewKind(file.name);
      if (kind === 'image') {
        return {
          build: () => {
            const $image = el('div.preview-image', {}, el('img', {
              src: urlFor(file), alt: file.name,
              on: { error: () => $image.replaceWith(empty('alert', 'Görsel açılamadı', 'Dosya bozuk ya da uzantısı içeriğiyle uyuşmuyor olabilir.')) },
            }));
            return $image;
          },
        };
      }
      if (kind === 'pdf') {
        return { build: () => el('iframe.preview-pdf', { src: urlFor(new Blob([file], { type: 'application/pdf' })), title: file.name }) };
      }
      const text = WN.files.decodeText(new Uint8Array(await file.slice(0, TEXT_LIMIT).arrayBuffer()));
      if (text === null) {
        return { build: () => empty(fileIcon(file.name), 'Bu dosya türü önizlenemiyor', 'Yolu kopyalayıp Dosya Gezgini\'nde ya da kendi programında açabilirsiniz. İndirilen kopyada yapılan değişiklik özgün dosyaya yansımaz.') };
      }
      const truncated = file.size > TEXT_LIMIT;
      return {
        text, truncated,
        build: () => [truncated && el('p.notice', { text: 'Dosya büyük olduğu için ilk 1 MB gösteriliyor.' }), el('pre.preview-text', { text, tabindex: '0' })],
      };
    }

    function urlFor(blob) {
      objectUrl = URL.createObjectURL(blob);
      return objectUrl;
    }
  }

  function download(file) {
    const url = URL.createObjectURL(file);
    el('a', { href: url, download: file.name })[0].click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  WN.views.files = { render, entries };
})(window.WN);
