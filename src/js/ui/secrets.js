/* Bilgiler sekmesi: giriş, sunucu, veritabanı, adres gibi kayıtlar. Başlık, tür ve adres açık; kullanıcı adı, şifre, türe özel alanlar, ek alanlar ve ek bilgi kasa açılmadan okunamaz. */
(function (WN, $) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, iconButton, field, checkbox, select, empty, modal, confirm, copy, reportError } = WN.ui;

  // Türe özel alanlar, penceredeki sırasıyla. Kaydın şifreli bölümünde "fields" altında durur.
  const FIELDS = {
    database: t('Veritabanı adı'), index: t('Veritabanı numarası'), vhost: 'Virtual host', bucket: 'Bucket', folder: t('Klasör'),
    sender: t('Gönderen adresi'), domain: t('Etki alanı'), panel: t('Yönetim paneli'),
  };
  // Kayıt penceresinde türe göre değişenler. address, username, password: alan adları; example: adres örneği;
  // fields: görünecek türe özel alanlar ve örnekleri; extra: "Ek bilgi" açıklaması. Tür yalnızca farklı olanı yazar.
  const FORM = {
    address: t('Adres veya sunucu'), example: '', username: t('Kullanıcı adı'), password: t('Şifre'), fields: {},
    extra: t('Bağlantı dizesi, API anahtarı, kurtarma kodu gibi.'),
  };
  const HOST = t('Sunucu ve port');
  const KINDS = [
    ['web', t('Web girişi'), 'globe', { address: t('Adres'), example: 'https://panel.ornek.com', extra: t('Kurtarma kodu, güvenlik sorusu gibi.') }],
    ['database', t('Veritabanı'), 'database', { address: HOST, example: 'sql01.ornek.local:1433', fields: { database: 'PortalDb' }, extra: t('Bağlantı dizesi, şema adı gibi.') }],
    ['server', t('Sunucu'), 'server', { address: t('Sunucu adı veya IP'), example: 'app01.ornek.local', fields: { domain: 'ORNEK' }, extra: t('SSH anahtarı, uzak masaüstü ayarı gibi.') }],
    ['api', t('API anahtarı'), 'code', {
      address: t('Adres'), example: 'https://api.ornek.com', username: t('İstemci kimliği'), password: t('API anahtarı'), extra: t('Token adresi, yetki kapsamı gibi.'),
    }],
    ['redis', 'Redis', 'memory', { address: HOST, example: 'redis01.ornek.local:6379', fields: { index: '0' }, extra: t('Bağlantı dizesi, anahtar öneki gibi.') }],
    ['rabbitmq', 'RabbitMQ', 'queue', {
      address: HOST, example: 'rabbit01.ornek.local:5672', fields: { vhost: '/', panel: 'http://rabbit01:15672' }, extra: t('Exchange ve kuyruk adları gibi.'),
    }],
    ['elasticsearch', 'Elasticsearch', 'text-search', {
      address: t('Adres'), example: 'https://elastic01.ornek.local:9200', fields: { panel: 'https://kibana01:5601' }, extra: t('Index adları, API anahtarı gibi.'),
    }],
    ['storage', t('Dosya depolama (S3)'), 'storage', {
      address: t('Adres'), example: 'https://minio.ornek.local:9000', username: t('Erişim anahtarı'), password: t('Gizli anahtar'),
      fields: { bucket: 'portal-dosyalar', panel: 'https://minio01:9001' }, extra: t('Bölge (region), bağlantı ayarları gibi.'),
    }],
    ['smtp', t('E-posta (SMTP)'), 'mail', { address: HOST, example: 'smtp.ornek.com:587', fields: { sender: 'bildirim@ornek.com' }, extra: t('TLS ayarı, gönderim sınırı gibi.') }],
    ['ftp', 'FTP / SFTP', 'folder-sync', { address: HOST, example: 'sftp.ornek.com:22', fields: { folder: '/gelen' }, extra: t('SSH anahtarı, sunucu parmak izi gibi.') }],
    ['vpn', 'VPN', 'shield', { example: 'vpn.ornek.com', fields: { domain: 'ORNEK' }, extra: t('Ön paylaşımlı anahtar, bağlantı grubu gibi.') }],
    ['other', t('Diğer'), 'key', {}],
  ];
  const MASK = '••••••••';
  const isLinked = (environment, secret) => environment.secrets.some(({ id }) => id === secret?.id);
  const kindOf = (key) => KINDS.find(([kind]) => kind === key) ?? [key, key, 'key', {}];
  const formOf = (key) => ({ ...FORM, ...kindOf(key)[3] });
  /** Listede "Ek bilgiyi göster" ile açılanlar: ek alanlar (extras: { name, value }), sonunda serbest metin (extra). */
  const extraLines = ({ extras = [], extra }) => [
    ...extras.map(({ name, value }) => ({ name: name || t('Değer'), value })),
    ...(extra ? [{ name: t('Ek bilgi'), value: extra }] : []),
  ];

  const NO_FILTER = { text: '', environment: '', kind: '' };
  const NO_ENVIRONMENT = '-'; // ortam süzgecinde, hiçbir ortama bağlı olmayanlar
  // Kayıt düzenlenince, kasa kilitlenince ve sekme değişince korunur; başka projeye geçince sıfırlanır.
  let filter = { ...NO_FILTER, projectId: null };

  function render($host, context) {
    const { ws } = context;
    $host.addClass('secrets');
    if (!ws.repo.vaultParams()) renderSetup($host, context);
    else renderList($host, context);
  }

  function renderSetup($host, { ws, rerender }) {
    const $password = el('input', { type: 'password', autocomplete: 'new-password' });
    const $repeat = el('input', { type: 'password', autocomplete: 'new-password' });
    const $error = el('p.form-error', { role: 'alert' });
    const $submit = button(t('Kasayı kur'), { variant: 'primary', type: 'submit' });
    $host.append(el('form.vault-form', {
      novalidate: true,
      on: {
        submit: async (event) => {
          event.preventDefault();
          const problem = WN.Vault.validate($password.val(), $repeat.val());
          $error.text(problem ?? '');
          if (problem) return;
          $submit.prop('disabled', true);
          try {
            ws.repo.setVaultParams(await ws.vault.create($password.val()));
            await ws.save();
            WN.shell.vaultChanged();
          } catch (error) {
            reportError(error);
            rerender();
          }
        },
      },
    },
    el('h3', { text: t('Şifre kasasını kurun') }),
    el('p', { text: t('Bütün projelerdeki şifreler tek bir ana parolayla şifrelenir. Ana parola hiçbir yere kaydedilmez; unutulursa kayıtlı şifreler geri getirilemez.') }),
    field(t('Ana parola'), $password, t('En az {count} karakter.', { count: WN.Vault.MIN_PASSWORD })),
    field(t('Ana parola (tekrar)'), $repeat),
    $error, el('div.actions', {}, $submit)));
  }

  function unlockBar() {
    const $password = el('input.form-control', { type: 'password', placeholder: t('Ana parola'), 'aria-label': t('Ana parola'), autocomplete: 'off' });
    const $error = el('p.form-error', { role: 'alert' });
    const $submit = button(t('Kasayı aç'), { variant: 'primary', type: 'submit' });
    return el('form.unlock-bar', {
      novalidate: true,
      on: {
        submit: async (event) => {
          event.preventDefault();
          $submit.prop('disabled', true);
          try {
            await WN.shell.unlockWith($password.val());
          } catch (error) {
            $error.text(WN.errorText(error));
            $submit.prop('disabled', false);
            $password.trigger('select');
          }
        },
      },
    },
    el('div', {}, el('strong', { text: t('Kasa kilitli') }), el('p.hint', { text: t('Kullanıcı adı ve şifreleri görmek, kayıt eklemek için açın.') })),
    $password, $submit, $error);
  }

  async function renderList($host, context) {
    const { ws, project, options, isCurrent } = context;
    const rows = ws.repo.secrets(project.id);
    const environments = ws.repo.environments(project.id);
    const unlocked = ws.vault.unlocked;

    // Listede yalnızca kullanıcı adı, türe özel alanlar ve "ek bilgi var mı" tutulur; şifre, göster/kopyala anında çözülür.
    const details = new Map();
    if (unlocked) {
      await Promise.all(rows.map(async (row) => {
        try {
          const data = await ws.vault.decrypt(row.id, row);
          details.set(row.id, { username: data.username, fields: data.fields ?? {}, hasPassword: !!data.password, hasExtra: extraLines(data).length > 0 });
        } catch (error) {
          details.set(row.id, { error: WN.errorText(error) });
        }
      }));
      if (!isCurrent() || !ws.vault.unlocked) return;
    }

    const entries = rows.map((row) => {
      const detail = details.get(row.id);
      const linked = environments.filter((environment) => isLinked(environment, row));
      const words = [row.title, kindOf(row.kind)[1], row.url, detail?.username, ...Object.values(detail?.fields ?? {}), ...linked.map(({ name }) => name)];
      return { row, environments: linked, text: WN.fold(words.join(' ')), $node: item(context, row, detail, linked) };
    });
    const $count = el('h2', { text: rows.length ? t('{count} kayıt', { count: rows.length }) : t('Bilgiler'), 'aria-live': 'polite' });
    const $clear = el('button.link', { type: 'button', text: t('Filtreyi temizle') }).prop('hidden', true);
    const $filters = filters(project, entries, environments, { target: options.secretId, $clear, draw });

    $host.empty();
    if (!unlocked) $host.append(unlockBar());
    if (unlocked || $filters) {
      $host.append(el('div.secrets-bar', {}, $count, $clear, el('span.spacer'), $filters,
        unlocked && button(t('Yeni kayıt'), { icon: 'plus', variant: 'primary', click: () => edit(context, null) })));
    }

    if (!rows.length) {
      $host.append(el('div.card', {}, empty('vault', t('Bu projede kayıtlı bilgi yok'), unlocked
        ? t('Web girişi, veritabanı, sunucu ya da API anahtarı ekleyebilirsiniz.')
        : t('Kayıt eklemek için önce kasayı açın.'))));
      return;
    }
    // Sütun adları görsel yardımdır; ekran okuyucu her satırdaki dt etiketlerini okur.
    const $list = el('ul.card.secret-list', {},
      unlocked && el('li.secret-columns', { 'aria-hidden': 'true' }, [t('Kayıt'), t('Kullanıcı adı'), t('Şifre')].map((text) => el('span', { text }))));
    const $none = el('div.card', {}, empty(null, t('Eşleşen kayıt yok'), t('Aramayı ya da seçimi değiştirin.')));
    $host.append($list, $none);
    draw();

    /** Satırlar yeniden çizilmez, takılıp çıkarılır: açılmış şifre ve ek bilgi süzerken kapanmaz. */
    function draw() {
      const shown = entries.filter(matches);
      const active = !!(filter.text.trim() || filter.environment || filter.kind);
      $count.text(active ? t('{shown}/{count} kayıt', { shown: shown.length, count: rows.length }) : t('{count} kayıt', { count: rows.length }));
      $clear.prop('hidden', !active);
      $list.children('.secret').detach();
      $list.append(shown.map(({ $node }) => $node)).prop('hidden', !shown.length);
      $none.prop('hidden', shown.length > 0);
    }
    if (options.secretId) $host.find(`[data-id="${options.secretId}"]`).addClass('highlight')[0]?.scrollIntoView({ block: 'center' });
  }

  const matches = ({ row, environments, text }) => WN.terms(filter.text).every((word) => text.includes(word))
    && (!filter.kind || row.kind === filter.kind)
    && (!filter.environment || (filter.environment === NO_ENVIRONMENT ? !environments.length : environments.some(({ id }) => id === filter.environment)));

  /**
   * Arama kutusu, ortam ve tür seçimi; tek kayıtta null. Yalnızca kayıtları birbirinden ayıran seçimler çizilir.
   * target: gösterilecek kaydın kimliği (aramadan gelinen ya da yeni kaydedilen); süzgece uymuyorsa süzgeç sıfırlanır.
   */
  function filters(project, entries, environments, { target, $clear, draw }) {
    const choices = (list) => (list.length > 1 ? list : []);
    const byEnvironment = choices([
      ...environments.filter((environment) => entries.some((entry) => entry.environments.includes(environment))).map(({ id, name }) => [id, name]),
      ...(entries.some((entry) => !entry.environments.length) ? [[NO_ENVIRONMENT, t('Ortamı olmayanlar')]] : []),
    ]);
    const byKind = choices(KINDS.filter(([kind]) => entries.some(({ row }) => row.kind === kind)));

    if (filter.projectId !== project.id || entries.length < 2) filter = { ...NO_FILTER, projectId: project.id };
    // Seçili ortamın ya da türün son kaydı silinmiş olabilir.
    if (!byEnvironment.some(([key]) => key === filter.environment)) filter.environment = '';
    if (!byKind.some(([key]) => key === filter.kind)) filter.kind = '';
    const wanted = entries.find(({ row }) => row.id === target);
    if (wanted && !matches(wanted)) Object.assign(filter, NO_FILTER);
    if (entries.length < 2) return null;

    const $text = el('input.form-control', { type: 'search', placeholder: t('Ad veya adres süz'), 'aria-label': t('Bilgileri süz'), val: filter.text });
    $text.on('input', () => { filter.text = $text.val(); draw(); });
    const choice = (key, all, label, list) => list.length > 0 && select([['', all], ...list], filter[key]).attr('aria-label', label)
      .on('change', (event) => { filter[key] = event.target.value; draw(); });
    const $selects = [
      choice('environment', t('Tüm ortamlar'), t('Ortama göre süz'), byEnvironment),
      choice('kind', t('Tüm türler'), t('Türe göre süz'), byKind),
    ].filter(Boolean);
    $clear.on('click', () => {
      Object.assign(filter, NO_FILTER);
      for (const $control of [$text, ...$selects]) $control.val('');
      draw();
      $text.trigger('focus'); // düğme gizlenince odak kaybolmasın
    });
    return el('div.secrets-filter', { role: 'search', 'aria-label': t('Bilgiler') }, el('div.filter', {}, icon('search'), $text), $selects);
  }

  /** environments: kaydın bağlı olduğu ortamlar. */
  function item(context, row, detail, environments) {
    const { ws } = context;
    const [, kind, kindIcon] = kindOf(row.kind);
    const form = formOf(row.kind);
    const link = (url, text, attrs) => el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text, ...attrs });
    const url = WN.safeUrl(row.url);
    const fields = Object.entries(FIELDS).filter(([key]) => detail?.fields?.[key]).map(([key, label]) => {
      const value = detail.fields[key];
      const panel = key === 'panel' && WN.safeUrl(value);
      return panel ? link(panel, label, { title: value }) : el('span', { text: `${label}: ${value}` });
    });
    const read = async () => ws.vault.decrypt(row.id, row);
    const guarded = (work) => () => work().catch(reportError);

    const $password = el('code.secret-value', { text: MASK });
    const $extra = el('dl.secret-extra').prop('hidden', true);
    const extraLine = ({ name, value }) => el('div', {}, el('dt', { text: name }), el('dd', {}, el('code.secret-value', { text: value }),
      value && iconButton(t('Kopyala: {title}', { title: name }), 'copy', () => copy(value, t('"{title}" kopyalandı.', { title: name })))));
    const toggle = iconButton(t('Şifreyi göster'), 'eye', guarded(async () => {
      const visible = toggle.attr('aria-pressed') === 'true';
      $password.text(visible ? MASK : (await read()).password);
      toggle.attr({ 'aria-pressed': String(!visible), title: visible ? t('Şifreyi göster') : t('Şifreyi gizle'), 'aria-label': visible ? t('Şifreyi göster') : t('Şifreyi gizle') })
        .empty().append(icon(visible ? 'eye' : 'eye-off'));
    }), { 'aria-pressed': 'false' });
    const $extraToggle = el('button.link', {
      type: 'button', text: t('Ek bilgiyi göster'), 'aria-expanded': 'false',
      on: {
        click: guarded(async () => {
          const visible = !$extra.prop('hidden');
          const lines = visible ? [] : extraLines(await read()).map(extraLine);
          $extra.empty().append(lines).prop('hidden', visible);
          $extraToggle.text(visible ? t('Ek bilgiyi göster') : t('Ek bilgiyi gizle')).attr('aria-expanded', String(!visible));
        }),
      },
    });

    return el('li.secret', { 'data-id': row.id },
      el('div.secret-head', {},
        icon(kindIcon),
        el('div.secret-title', {},
          el('strong', { text: row.title }),
          el('div.secret-meta', {}, el('span', { text: kind }),
            environments.length > 0 && el('span.secret-environments', { text: environments.map(({ name }) => name).join(', ') }),
            row.url && (url ? link(url, row.url) : el('span', { text: row.url })),
            fields,
            detail?.hasExtra && $extraToggle))),
      detail?.error && el('p.form-error', { text: detail.error }),
      (detail?.username || detail?.hasPassword) && el('dl.secret-fields', {},
        detail.username && el('div.username', {}, el('dt', { text: form.username === FORM.username ? t('Kullanıcı') : form.username }), el('dd', {}, el('code.secret-value', { text: detail.username }),
          iconButton(t('Kullanıcı adını kopyala'), 'copy', () => copy(detail.username, t('Kullanıcı adı kopyalandı.'))))),
        detail.hasPassword && el('div.password', {}, el('dt', { text: form.password }), el('dd', {}, $password, toggle,
          iconButton(t('Şifreyi kopyala'), 'copy', guarded(async () => copy((await read()).password, t('Şifre kopyalandı.'))))))),
      detail && el('div.secret-actions', {},
        !detail.error && iconButton(t('Düzenle'), 'edit', guarded(async () => edit(context, { ...row, ...(await read()) }))),
        iconButton(t('Sil'), 'trash', guarded(() => remove(context, row)))),
      detail?.hasExtra && $extra);
  }

  /** Kayıt penceresindeki ortam seçimi. save(): yazılan yeni ortamı da ekler, seçili ortamların kimliklerini verir. */
  function environmentPicker({ ws, project }, secret) {
    if (project.folder === '') return { $node: null, save: () => [] }; // Genel'in özetinde Ortamlar kartı yoktur
    const environments = ws.repo.environments(project.id);
    const options = environments.map((environment) => ({ id: environment.id, ...checkbox(environment.name, isLinked(environment, secret)) }));
    const $name = el('input', { type: 'text', maxlength: 60 });
    const $new = field(options.length ? t('Yeni ortam') : t('Ortam'), $name, t('Kaydedince Özet sekmesindeki Ortamlar kartına da eklenir.'))
      .append(WN.environments.suggestName($name, environments)).prop('hidden', options.length > 0);
    const $add = el('button.link', {
      type: 'button', text: t('Yeni ortam ekle'),
      on: {
        click: () => {
          $add.prop('hidden', true);
          $new.prop('hidden', false);
          $name.trigger('focus');
        },
      },
    });

    return {
      $node: options.length
        ? el('div.field', { role: 'group', 'aria-label': t('Ortam') },
          el('span.form-label', { text: t('Ortam') }), el('div.check-row', {}, options.map(({ $node }) => $node), $add), $new)
        : $new,
      save() {
        const chosen = new Set(options.filter(({ $input }) => $input.prop('checked')).map(({ id }) => id));
        const name = $name.val().trim();
        if (name) {
          // Aynı adda ortam varsa ikincisi açılmaz, kayıt ona bağlanır.
          const same = ws.repo.environments(project.id).find((environment) => WN.fold(environment.name) === WN.fold(name));
          chosen.add(same?.id ?? ws.repo.saveEnvironment({ project_id: project.id, name, url: '', server: '', secrets: [] }));
        }
        return [...chosen];
      },
    };
  }

  /** Kayıt penceresindeki ek alanlar: ad ve değer satırları. rows(): yazılanlar; ikisi de boş olan satır atlanır. */
  function extraEditor(secret) {
    const $rows = el('div.extra-rows');
    const $add = el('button.link', { type: 'button', text: t('Alan ekle'), on: { click: () => add().find('input').trigger('focus') } });

    function add({ name = '', value = '' } = {}) {
      const $row = el('div.extra-row', {},
        el('input.form-control', { type: 'text', val: name, maxlength: 100, placeholder: t('Ad'), 'aria-label': t('Ad'), autocomplete: 'off', spellcheck: 'false' }),
        // Değer birden çok satır olabilir (SSH anahtarı gibi); kutu yazdıkça uzar.
        el('textarea.form-control', { rows: 1, val: value, placeholder: t('Değer'), 'aria-label': t('Değer'), spellcheck: 'false' }),
        iconButton(t('Alanı kaldır'), 'close', () => {
          const $near = $row.next().length ? $row.next() : $row.prev();
          $row.remove();
          ($near.length ? $near.find('input') : $add).trigger('focus'); // düğme silinince odak kaybolmasın
        }));
      return $row.appendTo($rows);
    }
    for (const row of secret?.extras ?? []) add(row);

    return {
      $node: el('div.field', { role: 'group', 'aria-label': t('Ek alanlar') },
        el('span.form-label', { text: t('Ek alanlar') }), $rows, el('div', {}, $add)),
      rows: () => $rows.children().get()
        .map((row) => ({ name: $(row).find('input').val().trim(), value: $(row).find('textarea').val() }))
        .filter(({ name, value }) => name || value.trim()),
    };
  }

  function edit(context, secret) {
    const { ws, project, rerender } = context;
    const $title = el('input', { type: 'text', val: secret?.title ?? '', maxlength: 200 });
    const $kind = select(KINDS, secret?.kind ?? 'web');
    const $url = el('input', { type: 'text', val: secret?.url ?? '', spellcheck: 'false' });
    const $username = el('input', { type: 'text', val: secret?.username ?? '', autocomplete: 'off', spellcheck: 'false' });
    const $password = el('input', { type: 'password', val: secret?.password ?? '', autocomplete: 'new-password', spellcheck: 'false' });
    const environments = environmentPicker(context, secret);
    const extras = extraEditor(secret);
    const $extra = el('textarea', { rows: 4, val: secret?.extra ?? '', spellcheck: 'false' });
    const special = Object.entries(FIELDS).map(([key, label]) => {
      const $input = el('input', { type: 'text', val: secret?.fields?.[key] ?? '', maxlength: 500, autocomplete: 'off', spellcheck: 'false' });
      return { key, $input, $node: field(label, $input) };
    });
    const $special = el('div.field-row', {}, special.map(({ $node }) => $node));
    const $address = field(FORM.address, $url, t('Başlık ve adres aranabilsin diye şifrelenmez.'));
    const $usernameField = field(FORM.username, $username);
    const $passwordField = field(FORM.password, $password);
    const $extraField = field(t('Ek bilgi'), $extra, FORM.extra);

    /** Pencereyi seçili türe uydurur. Dolu alan, yeni türde olmasa da görünür kalır; yazılan bilgi kendiliğinden silinmez. */
    function adapt() {
      const kind = $kind.val();
      const form = formOf(kind);
      $title.attr('placeholder', kind === 'web' || kind === 'other' ? t('Test ortamı yönetim paneli') : t('{kind}, test ortamı', { kind: kindOf(kind)[1] }));
      $url.attr('placeholder', form.example);
      for (const [$field, label] of [[$address, form.address], [$usernameField, form.username], [$passwordField, form.password]]) $field.find('label').text(label);
      $extraField.find('.form-text').text(form.extra);
      for (const { key, $input, $node } of special) {
        $input.attr('placeholder', form.fields[key] ?? '');
        $node.prop('hidden', !Object.hasOwn(form.fields, key) && !$input.val().trim());
      }
      $special.prop('hidden', special.every(({ $node }) => $node.prop('hidden')));
    }
    $kind.on('change', adapt);
    adapt();

    const toggle = iconButton(t('Şifreyi göster'), 'eye', () => {
      const hidden = $password.attr('type') === 'password';
      $password.attr('type', hidden ? 'text' : 'password');
      toggle.empty().append(icon(hidden ? 'eye-off' : 'eye'));
    });

    const { $dialog } = modal({
      title: secret ? t('Kaydı düzenle') : t('Yeni kayıt'),
      body: [
        el('div.field-row', {}, field(t('Başlık'), $title), field(t('Tür'), $kind)),
        environments.$node,
        $address,
        el('fieldset', {},
          el('legend', { text: t('Şifreli alanlar') }),
          $special,
          $usernameField,
          el('div.with-button', {}, $passwordField, toggle),
          extras.$node,
          $extraField),
      ],
      submit: t('Kaydet'),
      onSubmit: async () => {
        const title = $title.val().trim();
        if (!title) throw new WN.UserError(t('Başlık yazın.'));
        const id = secret?.id ?? ws.repo.newSecretId();
        const fields = Object.fromEntries(special.map(({ key, $input }) => [key, $input.val().trim()]).filter(([, value]) => value));
        const encrypted = await ws.vault.encrypt(id, { username: $username.val(), password: $password.val(), extra: $extra.val(), extras: extras.rows(), fields });
        ws.repo.saveSecret({
          id, projectId: project.id, title, kind: $kind.val(), url: $url.val().trim(), ...encrypted,
          environments: environments.save(),
        });
        await ws.save();
        rerender({ secretId: id });
      },
    });
    $dialog.attr('data-secret', ''); // kasa kilitlenince kapanır
  }

  async function remove({ ws, rerender }, row) {
    const accepted = await confirm({
      title: t('Kayıt silinsin mi?'), text: t('"{title}" kaydı silinir. Yalnızca yedekten geri getirilebilir.', { title: row.title }), submit: t('Kaydı sil'),
    });
    if (!accepted) return;
    ws.repo.deleteSecret(row.id);
    await ws.save();
    rerender();
  }

  WN.views.secrets = { render, kindOf };
})(window.WN, window.jQuery);
