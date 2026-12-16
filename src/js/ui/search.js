/* Üst çubuktaki genel arama (Ctrl+K): projeler, işler, linkler, ortamlar, komutlar, notlar, günlük ve yayın kayıtları, bilgi kayıtlarının başlıkları, dosya adları ve isteğe bağlı dosya içeriği. */
(function (WN, $) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, iconButton, fileIcon, copy } = WN.ui;

  /** Eşleşmenin çevresinden kısa bir parça. */
  function snippet(text, query) {
    const flat = text.replace(/\s+/g, ' ');
    // fold() bazı karakterlerde uzunluğu değiştirebilir; konum yaklaşık olsa da yeterlidir.
    const at = WN.fold(flat).indexOf(WN.terms(query)[0]);
    const start = Math.max(0, at - 40);
    return `${start > 0 ? '…' : ''}${flat.slice(start, start + 140)}`;
  }

  function create(ws) {
    let contentSearch = null;
    let stale = false; // yazılan sorgunun sonucu henüz çizilmedi
    const $input = el('input.form-control', {
      type: 'search', id: 'global-search', placeholder: t('Tüm projelerde ara'), 'aria-label': t('Tüm projelerde ara'), autocomplete: 'off',
    });
    const $panel = el('div.search-panel').prop('hidden', true);
    const $root = el('div.search', {}, icon('search'), $input, el('kbd', { 'aria-hidden': 'true', text: 'Ctrl K' }), $panel);

    function stopContentSearch() {
      contentSearch?.abort();
      contentSearch = null;
    }

    function close() {
      stale = false;
      stopContentSearch();
      $panel.prop('hidden', true);
    }

    function go(...target) {
      close();
      $input.trigger('blur');
      WN.shell.open(...target);
    }

    /** mark: simge adı ya da hazır öğe (proje logosu). */
    function result(mark, title, detail, target) {
      return el('li', {}, el('button.result', { type: 'button', on: { click: () => go(...target) } },
        typeof mark === 'string' ? icon(mark) : mark, el('span.result-text', {}, el('strong', { text: title }), detail && el('small', { text: detail }))));
    }

    /** Link, projeye gitmeden doğrudan yeni sekmede açılır. */
    function linkResult({ title, url, project }) {
      return el('li', {}, el('a.result', { href: url, target: '_blank', rel: 'noopener noreferrer', on: { click: close } },
        icon('globe'), el('span.result-text', {}, el('strong', { text: title }), el('small', { text: `${project} · ${WN.shortUrl(url)}` })), icon('external')));
    }

    /** Komut, projeye gitmeden doğrudan kopyalanır; projedeki yerine sağdaki düğme götürür. */
    function snippetResult({ id, project_id: projectId, title, kind, body, project }, query) {
      return el('li', {},
        el('button.result', {
          type: 'button', title: body.slice(0, WN.snippets.PREVIEW),
          on: { click: () => { close(); $input.trigger('blur'); copy(body, t('"{title}" kopyalandı.', { title })); } },
        }, icon(WN.snippets.iconOf(kind)), el('span.result-text', {}, el('strong', { text: title }), el('small', { text: `${project} · ${snippet(body, query)}` })), icon('copy')),
        iconButton(t('Projede aç: {title}', { title }), 'chevron', () => go(projectId, 'overview', { snippetId: id })));
    }

    function group(title, items) {
      return items.length ? el('section', {}, el('h3', { text: title }), el('ul', {}, items)) : null;
    }

    function render() {
      stopContentSearch();
      stale = false;
      const query = $input.val().trim();
      if (!query) { close(); return; }
      const found = ws.repo.search(query);
      const files = ws.searchFiles(query);
      const groups = [
        group(t('Projeler'), found.projects.map((row) => result(WN.logo.projectMark(row, ws.missing.has(row.id)), row.name, row.archived ? t('Arşivde') : '', [row.id]))),
        group(t('İşler'), found.tasks.map((row) => result('task', row.title,
          [row.project, WN.tasks.statusOf(row.status)[1], row.waiting_for || row.detail.slice(0, 140)].filter(Boolean).join(' · '), [row.project_id, 'tasks', { taskId: row.id }]))),
        group(t('Linkler'), found.links.map(linkResult)),
        group(t('Ortamlar'), found.environments.map((row) => result('server', row.name,
          [row.project, row.url && WN.shortUrl(row.url), row.server].filter(Boolean).join(' · '), [row.project_id, 'overview', { environmentId: row.id }]))),
        group(t('Komutlar'), found.snippets.map((row) => snippetResult(row, query))),
        group(t('Notlar'), found.notes.map((row) => result('note', row.title, `${row.project} · ${snippet(row.body, query)}`, [row.project_id, 'notes', { noteId: row.id }]))),
        group(t('Günlük'), found.entries.map((row) => result('entry', snippet(row.text, query), `${row.project} · ${WN.formatLongDay(WN.fromDayKey(row.day))}`, [null, 'journal', { day: row.day, entryId: row.id }]))),
        group(t('Yayınlar'), found.releases.map((row) => result('release', `${row.version} · ${row.environment}`,
          [row.project, WN.formatLongDay(WN.fromDayKey(row.day)), row.detail.slice(0, 140)].filter(Boolean).join(' · '), [null, 'journal', { day: row.day, entryId: row.id }]))),
        group(t('Bilgiler'), found.secrets.map((row) => result(WN.views.secrets.kindOf(row.kind)[2], row.title, [row.project, row.url].filter(Boolean).join(' · '), [row.project_id, 'secrets', { secretId: row.id }]))),
        group(t('Dosya adları'), files.map(({ project, path }) => result(fileIcon(path), path.split('/').at(-1), `${project.name} · ${path}`, [project.id, 'files', { path }]))),
      ].filter(Boolean);

      const $contents = el('div.content-search');
      $panel.empty().prop('hidden', false).append(
        groups.length ? groups : el('p.hint', { text: t('Kayıtlarda ve dosya adlarında sonuç yok.') }),
        ws.scanning && el('p.hint', { text: t('Dosya adları hâlâ taranıyor; sonuçlar eksik olabilir.') }),
        $contents);
      if (query.length >= 3) {
        $contents.append(button(t('Metin dosyalarının içinde de ara'), { icon: 'search', click: () => searchContents(query, $contents) }));
      }
    }

    async function searchContents(query, $contents) {
      const controller = new AbortController();
      contentSearch = controller;
      const $list = el('ul');
      const $status = el('p.hint', { text: t('Dosyaların içinde aranıyor…') });
      $contents.empty().append(el('h3', { text: t('Dosya içerikleri') }), $list, $status);
      let count = 0;
      await ws.searchContents(query, {
        signal: controller.signal,
        onHit: ({ project, path, line, text }) => {
          count += 1;
          $list.append(result(fileIcon(path), path.split('/').at(-1), `${project.name} · ${t('satır {line}', { line: String(line) })}: ${text}`, [project.id, 'files', { path }]));
        },
      });
      if (!controller.signal.aborted) $status.text(count ? t('{count} dosyada bulundu.', { count }) : t('Dosya içeriklerinde sonuç yok.'));
    }

    const renderSoon = WN.debounce(() => { if (stale) render(); }, 150);
    $input.on('input', () => { stale = true; renderSoon(); });
    $input.on('focus', () => { if ($input.val().trim() && $panel.prop('hidden')) render(); });
    $root.on('keydown', (event) => {
      if (event.key === 'Escape') { close(); $input.trigger('blur'); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
        if (event.key === 'Enter' && event.target === $input[0]) {
          if (stale || $panel.prop('hidden')) render(); // hızlı yazılınca önceki sorgunun sonucu açılmasın
          $panel.find('.result')[0]?.click();
        }
        return;
      }
      event.preventDefault();
      const items = [$input[0], ...$panel.find('.result, .content-search button').get()];
      const next = items.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
      items[Math.min(Math.max(next, 0), items.length - 1)].focus();
    });
    $(document).off('pointerdown.search').on('pointerdown.search', (event) => {
      if (!$root[0].contains(event.target)) close();
    });
    return $root;
  }

  WN.search = { create };
})(window.WN, window.jQuery);
