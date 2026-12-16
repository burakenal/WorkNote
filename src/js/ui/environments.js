/* Projenin ortamları (Test, Canlı…) ve yayın kaydı: proje özetindeki kart, yayın penceresi ve yayın geçmişi. */
(function (WN) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, iconButton, field, pickList, select, cardHead, modal, confirm, copy, reportError } = WN.ui;

  const NAMES = [t('Geliştirme'), 'Test', t('Ön canlı'), t('Canlı')];
  const LIVE = ['canli', 'production']; // önerilen son adın bütün dillerdeki hali (fold); ortamın adı dil değişince çevrilmez
  const VERSION_HINTS = 10;
  const NOTE_LENGTH = 2000;

  const isLive = (name) => LIVE.includes(WN.fold(name)); // diğerleriyle karışmasın diye kırmızı noktayla ayrılır

  /** Alanın altında açılan öneri listesi. field() çağrıldıktan sonra bağlanır. */
  function suggest($input, values) {
    const id = `${$input.attr('id')}-list`;
    $input.attr({ list: id, autocomplete: 'off' });
    return el('datalist', { id }, values.map((value) => el('option', { value })));
  }

  /** Ortam adı alanına, projede henüz olmayan alışılmış adları önerir. */
  const suggestName = ($input, environments) => suggest($input, NAMES.filter((name) => !environments.some((other) => WN.fold(other.name) === WN.fold(name))));

  /** Proje özetindeki kart. options.environmentId: aramadan gelinen ortam. */
  function card({ ws, project, options }) {
    const $card = el('section.card.environments', { 'aria-label': t('Ortamlar') });

    function draw() {
      const environments = ws.repo.environments(project.id);
      const releases = ws.repo.releases(project.id);
      $card.toggleClass('slim', !environments.length).empty().append(
        cardHead(t('Ortamlar'),
          el('span.spacer'),
          el('div.actions', {},
            releases.length > 0 && button(t('Yayın geçmişi ({count})', { count: releases.length }), { small: true, click: () => history(ws, project, draw) }),
            button(t('Ortam ekle'), { small: true, click: () => edit(null, environments) }))),
        environments.length
          ? el('ul.environment-list', {}, environments.map((environment) => item(environment, environments, releases.find((release) => release.environment_id === environment.id))))
          : el('p.card-empty', { text: t('Test ve canlı ortamı ekleyin: adresi, sunucusu, bilgi kayıtları ve yayındaki sürümü burada durur.') }));
    }

    /** last: ortamdaki son yayın; yayındaki sürüm odur. */
    function item(environment, environments, last) {
      const { name, url, server, secrets } = environment;
      const line = (label, ...content) => el('div.environment-line', {}, el('small', { text: label }), content);
      return el(`li.environment${environment.id === options.environmentId ? '.highlight' : ''}`, { 'data-id': environment.id },
        el('header', {},
          isLive(name) && el('span.dot.live'),
          el('h3', { text: name }),
          last && el('span.version', { text: last.version, title: t('Yayındaki sürüm') }),
          el('span.spacer'),
          iconButton(t('{name} ortamını düzenle', { name }), 'edit', () => edit(environment, environments))),
        url && line(t('Adres'), el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: WN.shortUrl(url), title: url })),
        server && line(t('Sunucu'), el('span.environment-server', { text: server }), iconButton(t('Sunucuyu kopyala'), 'copy', () => copy(server, t('Sunucu kopyalandı.')))),
        secrets.length > 0 && line(t('Bilgiler'), el('span.environment-secrets', {}, secrets.map((secret) => el('button.link', {
          type: 'button', text: secret.title, title: t('Bilgi kaydını aç'), on: { click: () => WN.shell.open(project.id, 'secrets', { secretId: secret.id }) },
        })))),
        el('footer', {},
          el('small', { text: last ? t('Son yayın: {day}', { day: WN.formatPastDay(WN.fromDayKey(last.day)) }) : t('Yayın kaydı yok'), title: last && WN.formatLongDay(WN.fromDayKey(last.day)) }),
          el('span.spacer'),
          button(t('Yayın ekle'), { small: true, click: () => editRelease(ws, { project_id: project.id, environment_id: environment.id }, { onDone: draw }) })));
    }

    function edit(environment, environments) {
      const others = environments.filter((other) => other.id !== environment?.id);
      const places = [...others.map((other) => t('{name} ortamından önce', { name: other.name })), t('En sonda')];
      const linked = new Set(environment?.secrets.map((secret) => secret.id));
      const $name = el('input', { type: 'text', val: environment?.name ?? '', maxlength: 60 });
      const $url = el('input', { type: 'text', inputmode: 'url', val: environment?.url ?? '', autocomplete: 'off', spellcheck: 'false' });
      const $server = el('input', { type: 'text', val: environment?.server ?? '', maxlength: 200, autocomplete: 'off', spellcheck: 'false', placeholder: t('app01 ya da \\\\app01\\Siteler\\Portal') });
      const $place = select(places.map((text, index) => [String(index), text]), String(environment ? environments.indexOf(environment) : others.length));
      const secrets = ws.repo.secrets(project.id).map((secret) => ({
        ...secret, $input: el('input.form-check-input', { type: 'checkbox', prop: { checked: linked.has(secret.id) } }),
      }));
      const $nameField = field(t('Ad'), $name);

      const dialog = modal({
        title: environment ? t('Ortamı düzenle') : t('Ortam ekle'),
        body: [
          others.length ? el('div.field-row', {}, $nameField, field(t('Sıra'), $place)) : $nameField,
          suggestName($name, others),
          field(t('Adres'), $url),
          field(t('Sunucu'), $server, t('Şifrelenmez. Parolaları Bilgiler sekmesine kaydedin.')),
          el('div.field', { role: 'group', 'aria-label': t('Bilgi kayıtları') },
            el('span.form-label', { text: t('Bilgi kayıtları') }),
            secrets.length ? el('ul.pick-list', {}, secrets.map(({ $input, title, kind, url }) => el('li', {}, el('label.form-check', {}, $input,
              el('span', {}, el('strong', { text: title }), el('small', { text: [WN.views.secrets.kindOf(kind)[1], url].filter(Boolean).join(' · ') })))))) : null,
            el('p.form-text', { text: secrets.length ? t('Seçtikleriniz ortamın kartında görünür; şifre yine kasada kalır.') : t('Bu projede bilgi kaydı yok. Bilgiler sekmesinde ekledikten sonra burada seçebilirsiniz.') })),
        ],
        extra: environment && button(t('Ortamı sil'), {
          variant: 'danger', icon: 'trash', click: async () => {
            const accepted = await confirm({
              title: t('Ortam silinsin mi?'), text: t('"{name}" ortamı silinir. Yayın geçmişi ve bilgi kayıtları kalır.', { name: environment.name }), submit: t('Ortamı sil'),
            });
            if (!accepted) return;
            dialog.close();
            ws.repo.deleteEnvironment(environment.id);
            draw();
            await ws.save();
          },
        }),
        submit: t('Kaydet'),
        onSubmit: async () => {
          const name = $name.val().trim();
          if (!name) throw new WN.UserError(t('Ortamın adını yazın.'));
          if (others.some((other) => WN.fold(other.name) === WN.fold(name))) throw new WN.UserError(t('Bu projede aynı adda bir ortam var.'));
          const url = $url.val().trim() ? WN.typedUrl($url.val()) : '';
          if (url === null) throw new WN.UserError(t('Geçerli bir web adresi yazın. Örnek: https://test.ornek.com'));
          ws.repo.saveEnvironment({
            id: environment?.id, project_id: project.id, name, url, server: $server.val().trim(), position: Number($place.val()),
            secrets: secrets.filter(({ $input }) => $input.prop('checked')).map((secret) => secret.id),
          });
          draw();
          await ws.save();
        },
      });
    }

    draw();
    return $card;
  }

  /**
   * Yayın penceresi. release.id yoksa yeni yayın ekler; ortam seçili gelir.
   * onDone, kayıt ya da silmeden sonra pencere kapanınca bir kez çağrılır.
   */
  function editRelease(ws, release, { onDone }) {
    const environments = ws.repo.environments(release.project_id).map((environment) => [environment.id, environment.name]);
    if (!release.environment_id) environments.push(['', t('{name} (silinmiş ortam)', { name: release.environment })]);
    const $version = el('input', { type: 'text', val: release.version ?? '', maxlength: 60, spellcheck: 'false' });
    const $environment = select(environments, release.environment_id ?? '');
    const $day = el('input', { type: 'date', val: release.day ?? WN.dayKey(), max: WN.dayKey() });
    const $detail = el('textarea.release-note', { rows: 4, val: release.detail ?? '', maxlength: NOTE_LENGTH });
    const $versionField = field(t('Sürüm'), $version);
    const versions = [...new Set(ws.repo.releases(release.project_id).map((row) => row.version))].slice(0, VERSION_HINTS);
    let changed = false;

    function chosenDay() {
      if ($day[0].validity.badInput || !$day.val()) throw new WN.UserError(t('Günü seçin.'));
      if ($day.val() > WN.dayKey()) throw new WN.UserError(t('İleri tarihli yayın kaydedilemez. Planlanan yayın için iş ekleyin.'));
      return $day.val();
    }

    const dialog = modal({
      title: release.id ? t('Yayını düzenle') : t('Yayın ekle'),
      body: [
        $versionField, suggest($version, versions),
        el('div.field-row', {}, field(t('Ortam'), $environment), field(t('Gün'), $day)),
        field(t('Neler değişti?'), $detail, t('İsteğe bağlı. Yayın, bu notla birlikte Günlük\'te ve haftalık raporda görünür.')),
        el('div.actions', {}, button(t('Yapılanlardan seç'), {
          small: true, title: t('Önceki yayından beri biten işler ve commit\'ler'),
          click: async () => {
            try {
              const id = $environment.val() || null;
              const environment = id ? $environment[0].selectedOptions[0].text : release.environment;
              await pickChanges(ws, { ...release, environment_id: id, environment, day: chosenDay() }, $detail);
            } catch (error) {
              reportError(error);
            }
          },
        })),
      ],
      extra: release.id && button(t('Yayını sil'), {
        variant: 'danger', icon: 'trash', click: async () => {
          const accepted = await confirm({
            title: t('Yayın kaydı silinsin mi?'), text: t('"{version}" yayını geçmişten ve Günlük\'ten silinir. Yalnızca yedekten geri getirilebilir.', { version: release.version }), submit: t('Yayını sil'),
          });
          if (!accepted) return;
          ws.repo.deleteRelease(release.id);
          changed = true;
          dialog.close();
          await ws.save();
        },
      }),
      submit: t('Kaydet'),
      onSubmit: async () => {
        const version = $version.val().trim();
        if (!version) throw new WN.UserError(t('Sürümü yazın. Sürüm numaranız yoksa kısa bir ad verin.'));
        const day = chosenDay();
        ws.repo.saveRelease({
          id: release.id, project_id: release.project_id, environment_id: $environment.val() || null, environment_name: release.environment,
          version, day, detail: $detail.val().trim(),
        });
        changed = true;
        await ws.save();
      },
      onClose: () => { if (changed) onDone(); },
    });
  }

  /** Önceki yayından beri biten işleri ve commit'leri seçtirip yayın notuna satır satır ekler; notta olanlar listelenmez. */
  async function pickChanges(ws, release, $detail) {
    let source = null;
    let commits = [];
    let failed = false;
    try {
      source = await ws.repositories(release.project_id);
      commits = await WN.git.allCommits(source?.found ?? []);
    } catch (error) {
      console.warn('Kaynak klasörü okunamadı', error);
      failed = true; // biten işler yine seçilebilir
    }
    const { environment } = release;
    const { previous, rows } = WN.journal.sinceRelease(ws.repo, commits, release);
    const noted = new Set(WN.journal.linesOf($detail.val()));
    const list = pickList(rows.filter(({ title }) => !noted.has(title.trim())).map(({ kind, title, at, detail }) => (
      { title, detail: [kind === 'task' ? t('Biten iş') : 'Commit', detail, WN.formatRelative(at)].filter(Boolean).join(' · ') })));

    /** İzin penceresi yalnızca tıklamayla açılabilir; izin gelince liste commit'lerle yeniden açılır. */
    async function allow() {
      try {
        if (!(await WN.files.ensurePermission(source.handle, 'read'))) return;
        dialog.close();
        await pickChanges(ws, release, $detail);
      } catch (error) {
        reportError(error);
      }
    }

    const dialog = modal({
      title: t('Yapılanlardan seç'),
      body: [
        el('p.hint', {
          text: previous
            ? t('{environment} ortamında önceki yayın: {version}, {day}. Seçtikleriniz yayın notuna satır satır eklenir.', { environment, version: previous.version, day: WN.formatLongDay(WN.fromDayKey(previous.day)) })
            : t('{environment} ortamında önceki yayın yok; bugüne kadar yapılanlar listelenir. Seçtikleriniz yayın notuna satır satır eklenir.', { environment }),
        }),
        failed && el('p.notice', {}, icon('alert'), el('span', { text: t('Kaynak klasörü okunamadı; commit\'ler listede yok. Projenin Özet sekmesinden yeniden seçin.') })),
        source && !source.allowed && el('p.notice', {}, icon('alert'),
          el('span', { text: t('Tarayıcı kaynak klasörü için yeniden izin istiyor; commit\'ler listede yok.') }), button(t('İzin ver'), { small: true, click: allow })),
        !source && !failed && el('p.notice.quiet', {}, icon('info'),
          el('span', { text: t('Commit\'leri de görmek için projenin Özet sekmesindeki Kaynak kod kartından klasör seçin.') })),
        list.count ? list.$nodes : el('p', { text: rows.length ? t('Yapılanların hepsi notta var.') : t('Bu aralıkta biten iş ya da commit yok.') }),
      ],
      cancel: list.count ? t('Vazgeç') : t('Kapat'),
      submit: list.count ? t('Seçilenleri ekle') : null,
      onSubmit: () => {
        const chosen = list.chosen();
        if (!chosen.length) throw new WN.UserError(t('En az bir satır seçin.'));
        const note = [$detail.val().trimEnd(), ...chosen.map(({ title }) => title.trim())].filter(Boolean).join('\n');
        if (note.length > NOTE_LENGTH) throw new WN.UserError(t('Not en çok {limit} karakter olabilir. Daha az satır seçin.', { limit: NOTE_LENGTH }));
        $detail.val(note);
      },
    });
  }

  /** Projenin bütün yayınları; sürüme tıklanınca yayın penceresi açılır. */
  function history(ws, project, onChange) {
    const $host = el('div');

    function draw() {
      const releases = ws.repo.releases(project.id);
      $host.empty().append(releases.length ? el('table.table.releases', {},
        el('thead', {}, el('tr', {}, [t('Gün'), t('Ortam'), t('Sürüm'), t('Neler değişti')].map((text) => el('th', { scope: 'col', text })))),
        el('tbody', {}, releases.map((release) => el('tr', {},
          el('td.release-day', { text: WN.formatPastDay(WN.fromDayKey(release.day)), title: WN.formatLongDay(WN.fromDayKey(release.day)) }),
          el('td', { text: release.environment }),
          el('td', {}, el('button.link', { type: 'button', text: release.version, title: t('Düzenle'), on: { click: () => editRelease(ws, release, { onDone: () => { draw(); onChange(); } }) } })),
          el('td.release-detail', { text: release.detail })))))
        : el('p.hint', { text: t('Yayın kaydı yok.') }));
    }

    draw();
    modal({ title: t('Yayın geçmişi: {project}', { project: project.name }), body: $host, wide: true, cancel: t('Kapat') });
  }

  WN.environments = { card, editRelease, suggestName };
})(window.WN);
