/* Projenin ortamları (Test, Canlı…) ve yayın kaydı: proje özetindeki kart, yayın penceresi ve yayın geçmişi. */
(function (WN) {
  'use strict';

  const { el, icon, button, iconButton, field, select, cardHead, modal, confirm, copy, reportError } = WN.ui;

  const NAMES = ['Geliştirme', 'Test', 'Ön canlı', 'Canlı'];
  const HUES = ['gray', 'slate', 'slate', 'red']; // NAMES sırasıyla; canlı ortam dikkat ister
  const VERSION_HINTS = 10;

  const environmentHue = (name) => HUES[NAMES.findIndex((known) => WN.fold(known) === WN.fold(name))] ?? 'gray';

  /** Alanın altında açılan öneri listesi. field() çağrıldıktan sonra bağlanır. */
  function suggest($input, values) {
    const id = `${$input.attr('id')}-list`;
    $input.attr({ list: id, autocomplete: 'off' });
    return el('datalist', { id }, values.map((value) => el('option', { value })));
  }

  /** Proje özetindeki kart. options.environmentId: aramadan gelinen ortam. */
  function card({ ws, project, options }) {
    const $card = el('section.card.environments', { 'aria-label': 'Ortamlar' });

    function draw() {
      const environments = ws.repo.environments(project.id);
      const releases = ws.repo.releases(project.id);
      $card.toggleClass('slim', !environments.length).empty().append(
        cardHead('server', 'Ortamlar',
          el('span.spacer'),
          el('div.actions', {},
            releases.length > 0 && button(`Yayın geçmişi (${releases.length})`, { small: true, icon: 'clock', click: () => history(ws, project, draw) }),
            button('Ortam ekle', { icon: 'plus', small: true, click: () => edit(null, environments) }))),
        environments.length
          ? el('ul.environment-list', {}, environments.map((environment) => item(environment, environments, releases.find((release) => release.environment_id === environment.id))))
          : el('p.card-empty', { text: 'Test ve canlı ortamı ekleyin: adresi, sunucusu, şifre kayıtları ve yayındaki sürümü burada durur.' }));
    }

    /** last: ortamdaki son yayın; yayındaki sürüm odur. */
    function item(environment, environments, last) {
      const { name, url, server, secrets } = environment;
      const line = (iconName, label, ...content) => el('div.environment-line', { title: label }, icon(iconName), el('span.visually-hidden', { text: `${label}: ` }), content);
      return el(`li.environment.hue-${environmentHue(name)}${environment.id === options.environmentId ? '.highlight' : ''}`, { 'data-id': environment.id },
        el('header', {},
          el('h3', { text: name }),
          last && el('span.version', { text: last.version, title: 'Yayındaki sürüm' }),
          el('span.spacer'),
          iconButton(`${name} ortamını düzenle`, 'edit', () => edit(environment, environments))),
        url && line('globe', 'Adres', el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: WN.shortUrl(url), title: url })),
        server && line('server', 'Sunucu', el('span.environment-server', { text: server }), iconButton('Sunucuyu kopyala', 'copy', () => copy(server, 'Sunucu kopyalandı.'))),
        secrets.length > 0 && line('key', 'Şifreler', el('span.environment-secrets', {}, secrets.map((secret) => el('button.link', {
          type: 'button', text: secret.title, title: 'Şifre kaydını aç', on: { click: () => WN.shell.open(project.id, 'secrets', { secretId: secret.id }) },
        })))),
        el('footer', {},
          el('small', { text: last ? `Son yayın: ${WN.formatPastDay(WN.fromDayKey(last.day))}` : 'Yayın kaydı yok', title: last && WN.formatLongDay(WN.fromDayKey(last.day)) }),
          el('span.spacer'),
          button('Yayın ekle', { icon: 'release', small: true, click: () => editRelease(ws, { project_id: project.id, environment_id: environment.id }, { onDone: draw }) })));
    }

    function edit(environment, environments) {
      const others = environments.filter((other) => other.id !== environment?.id);
      const places = [...others.map((other) => `${other.name} ortamından önce`), 'En sonda'];
      const linked = new Set(environment?.secrets.map((secret) => secret.id));
      const $name = el('input', { type: 'text', val: environment?.name ?? '', maxlength: 60 });
      const $url = el('input', { type: 'text', inputmode: 'url', val: environment?.url ?? '', autocomplete: 'off', spellcheck: 'false' });
      const $server = el('input', { type: 'text', val: environment?.server ?? '', maxlength: 200, autocomplete: 'off', spellcheck: 'false', placeholder: 'app01 ya da \\\\app01\\Siteler\\Portal' });
      const $place = select(places.map((text, index) => [String(index), text]), String(environment ? environments.indexOf(environment) : others.length));
      const secrets = ws.repo.secrets(project.id).map((secret) => ({
        ...secret, $input: el('input.form-check-input', { type: 'checkbox', prop: { checked: linked.has(secret.id) } }),
      }));
      const $nameField = field('Ad', $name);

      const dialog = modal({
        title: environment ? 'Ortamı düzenle' : 'Ortam ekle',
        body: [
          others.length ? el('div.field-row', {}, $nameField, field('Sıra', $place)) : $nameField,
          suggest($name, NAMES.filter((name) => !others.some((other) => WN.fold(other.name) === WN.fold(name)))),
          field('Adres', $url),
          field('Sunucu', $server, 'Şifrelenmez. Parolaları Şifreler sekmesine kaydedin.'),
          el('div.field', { role: 'group', 'aria-label': 'Şifre kayıtları' },
            el('span.form-label', { text: 'Şifre kayıtları' }),
            secrets.length ? el('ul.pick-list', {}, secrets.map(({ $input, title, kind, url }) => el('li', {}, el('label.form-check', {}, $input,
              el('span', {}, el('strong', { text: title }), el('small', { text: [WN.views.secrets.kindOf(kind)[1], url].filter(Boolean).join(' · ') })))))) : null,
            el('p.form-text', { text: secrets.length ? 'Seçtikleriniz ortamın kartında görünür; şifre yine kasada kalır.' : 'Bu projede şifre kaydı yok. Şifreler sekmesinde ekledikten sonra burada seçebilirsiniz.' })),
        ],
        extra: environment && button('Ortamı sil', {
          variant: 'danger', icon: 'trash', click: async () => {
            const accepted = await confirm({
              title: 'Ortam silinsin mi?', text: `"${environment.name}" ortamı silinir. Yayın geçmişi ve şifre kayıtları kalır.`, submit: 'Ortamı sil',
            });
            if (!accepted) return;
            dialog.close();
            ws.repo.deleteEnvironment(environment.id);
            draw();
            await ws.save();
          },
        }),
        submit: 'Kaydet',
        onSubmit: async () => {
          const name = $name.val().trim();
          if (!name) throw new WN.UserError('Ortamın adını yazın.');
          if (others.some((other) => WN.fold(other.name) === WN.fold(name))) throw new WN.UserError('Bu projede aynı adda bir ortam var.');
          const url = $url.val().trim() ? WN.typedUrl($url.val()) : '';
          if (url === null) throw new WN.UserError('Geçerli bir web adresi yazın. Örnek: https://test.ornek.com');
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
    if (!release.environment_id) environments.push(['', `${release.environment} (silinmiş ortam)`]);
    const $version = el('input', { type: 'text', val: release.version ?? '', maxlength: 60, spellcheck: 'false' });
    const $environment = select(environments, release.environment_id ?? '');
    const $day = el('input', { type: 'date', val: release.day ?? WN.dayKey(), max: WN.dayKey() });
    const $detail = el('textarea', { rows: 4, val: release.detail ?? '', maxlength: 2000 });
    const $versionField = field('Sürüm', $version);
    const versions = [...new Set(ws.repo.releases(release.project_id).map((row) => row.version))].slice(0, VERSION_HINTS);
    let changed = false;

    const dialog = modal({
      title: release.id ? 'Yayını düzenle' : 'Yayın ekle',
      body: [
        $versionField, suggest($version, versions),
        el('div.field-row', {}, field('Ortam', $environment), field('Gün', $day)),
        field('Neler değişti?', $detail, 'İsteğe bağlı. Yayın, bu notla birlikte Günlük\'te ve haftalık raporda görünür.'),
      ],
      extra: release.id && button('Yayını sil', {
        variant: 'danger', icon: 'trash', click: async () => {
          const accepted = await confirm({
            title: 'Yayın kaydı silinsin mi?', text: `"${release.version}" yayını geçmişten ve Günlük'ten silinir. Yalnızca yedekten geri getirilebilir.`, submit: 'Yayını sil',
          });
          if (!accepted) return;
          ws.repo.deleteRelease(release.id);
          changed = true;
          dialog.close();
          await ws.save();
        },
      }),
      submit: 'Kaydet',
      onSubmit: async () => {
        const version = $version.val().trim();
        if (!version) throw new WN.UserError('Sürümü yazın. Sürüm numaranız yoksa kısa bir ad verin.');
        if ($day[0].validity.badInput || !$day.val()) throw new WN.UserError('Günü seçin.');
        if ($day.val() > WN.dayKey()) throw new WN.UserError('İleri tarihli yayın kaydedilemez. Planlanan yayın için iş ekleyin.');
        ws.repo.saveRelease({
          id: release.id, project_id: release.project_id, environment_id: $environment.val() || null, environment_name: release.environment,
          version, day: $day.val(), detail: $detail.val().trim(),
        });
        changed = true;
        await ws.save();
      },
      onClose: () => { if (changed) onDone(); },
    });
  }

  /** Projenin bütün yayınları; sürüme tıklanınca yayın penceresi açılır. */
  function history(ws, project, onChange) {
    const $host = el('div');

    function draw() {
      const releases = ws.repo.releases(project.id);
      $host.empty().append(releases.length ? el('table.table.releases', {},
        el('thead', {}, el('tr', {}, ['Gün', 'Ortam', 'Sürüm', 'Neler değişti'].map((text) => el('th', { scope: 'col', text })))),
        el('tbody', {}, releases.map((release) => el('tr', {},
          el('td.release-day', { text: WN.formatPastDay(WN.fromDayKey(release.day)), title: WN.formatLongDay(WN.fromDayKey(release.day)) }),
          el('td', { text: release.environment }),
          el('td', {}, el('button.link', { type: 'button', text: release.version, title: 'Düzenle', on: { click: () => editRelease(ws, release, { onDone: () => { draw(); onChange(); } }) } })),
          el('td.release-detail', { text: release.detail })))))
        : el('p.hint', { text: 'Yayın kaydı yok.' }));
    }

    draw();
    modal({ title: `Yayın geçmişi: ${project.name}`, body: $host, wide: true, cancel: 'Kapat' });
  }

  WN.environments = { card, editRelease };
})(window.WN);
