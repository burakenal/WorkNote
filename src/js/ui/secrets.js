/* Şifreler sekmesi. Başlık, tür ve adres açık; kullanıcı adı, şifre ve ek bilgi kasa açılmadan okunamaz. */
(function (WN) {
  'use strict';

  const { el, icon, scene, button, iconButton, field, select, tile, empty, modal, confirm, copy, reportError } = WN.ui;

  const KINDS = [
    ['web', 'Web girişi', 'globe'], ['database', 'Veritabanı', 'database'], ['server', 'Sunucu', 'server'],
    ['api', 'API anahtarı', 'code'], ['vpn', 'VPN', 'shield'], ['other', 'Diğer', 'key'],
  ];
  const MASK = '••••••••';
  const kindOf = (key) => KINDS.find(([kind]) => kind === key) ?? [key, key, 'key'];

  function render($host, context) {
    const { ws } = context;
    $host.addClass('secrets hue-red');
    if (!ws.repo.vaultParams()) renderSetup($host, context);
    else renderList($host, context);
  }

  function renderSetup($host, { ws, rerender }) {
    const $password = el('input', { type: 'password', autocomplete: 'new-password' });
    const $repeat = el('input', { type: 'password', autocomplete: 'new-password' });
    const $error = el('p.form-error', { role: 'alert' });
    const $submit = button('Kasayı kur', { variant: 'primary', type: 'submit' });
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
    scene('vault'),
    el('h3', { text: 'Şifre kasasını kurun' }),
    el('p', { text: 'Bütün projelerdeki şifreler tek bir ana parolayla şifrelenir. Ana parola hiçbir yere kaydedilmez; unutulursa kayıtlı şifreler geri getirilemez.' }),
    field('Ana parola', $password, `En az ${WN.Vault.MIN_PASSWORD} karakter.`),
    field('Ana parola (tekrar)', $repeat),
    $error, el('div.actions', {}, $submit)));
  }

  function unlockBar(withScene) {
    const $password = el('input.form-control', { type: 'password', placeholder: 'Ana parola', 'aria-label': 'Ana parola', autocomplete: 'off' });
    const $error = el('p.form-error', { role: 'alert' });
    const $submit = button('Kasayı aç', { variant: 'primary', type: 'submit' });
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
    }, withScene && scene('vault'), // kayıt yoksa aynı çizim aşağıdaki boş durumdadır
    el('div', {}, el('strong', { text: 'Kasa kilitli' }), el('p.hint', { text: 'Şifreleri görmek ve eklemek için açın.' })),
    $password, $submit, $error);
  }

  async function renderList($host, context) {
    const { ws, project, options, isCurrent } = context;
    const rows = ws.repo.secrets(project.id);
    const unlocked = ws.vault.unlocked;

    // Listede yalnızca kullanıcı adı ve "ek bilgi var mı" tutulur; şifre, göster/kopyala anında çözülür.
    const details = new Map();
    if (unlocked) {
      await Promise.all(rows.map(async (row) => {
        try {
          const data = await ws.vault.decrypt(row.id, row);
          details.set(row.id, { username: data.username, hasPassword: !!data.password, hasExtra: !!data.extra });
        } catch (error) {
          details.set(row.id, { error: WN.errorText(error) });
        }
      }));
      if (!isCurrent() || !ws.vault.unlocked) return;
    }

    $host.empty();
    if (!unlocked) $host.append(unlockBar(rows.length > 0));
    else {
      $host.append(el('div.secrets-bar', {}, el('h2', { text: rows.length ? `${rows.length} kayıt` : 'Şifreler' }), el('span.spacer'),
        button('Yeni kayıt', { icon: 'plus', variant: 'primary', click: () => edit(context, null) })));
    }

    if (!rows.length) {
      $host.append(el('div.card', {}, empty('key', 'Bu projede kayıtlı şifre yok', unlocked
        ? 'Web girişi, veritabanı, sunucu ya da API anahtarı ekleyebilirsiniz.'
        : 'Kayıt eklemek için önce kasayı açın.')));
      return;
    }
    // Sütun adları görsel yardımdır; ekran okuyucu her satırdaki dt etiketlerini okur.
    $host.append(el('ul.card.secret-list', {},
      unlocked && el('li.secret-columns', { 'aria-hidden': 'true' }, ['Kayıt', 'Kullanıcı adı', 'Şifre'].map((text) => el('span', { text }))),
      rows.map((row) => item(context, row, details.get(row.id)))));
    if (options.secretId) $host.find(`[data-id="${options.secretId}"]`).addClass('highlight')[0]?.scrollIntoView({ block: 'center' });
  }

  function item(context, row, detail) {
    const { ws } = context;
    const [, kind, kindIcon] = kindOf(row.kind);
    const url = WN.safeUrl(row.url);
    const read = async () => ws.vault.decrypt(row.id, row);
    const guarded = (work) => () => work().catch(reportError);

    const $password = el('code.secret-value', { text: MASK });
    const $extra = el('pre.secret-extra').prop('hidden', true);
    const toggle = iconButton('Şifreyi göster', 'eye', guarded(async () => {
      const visible = toggle.attr('aria-pressed') === 'true';
      $password.text(visible ? MASK : (await read()).password);
      toggle.attr({ 'aria-pressed': String(!visible), title: visible ? 'Şifreyi göster' : 'Şifreyi gizle', 'aria-label': visible ? 'Şifreyi göster' : 'Şifreyi gizle' })
        .empty().append(icon(visible ? 'eye' : 'eye-off'));
    }), { 'aria-pressed': 'false' });
    const $extraToggle = el('button.link', {
      type: 'button', text: 'Ek bilgiyi göster', 'aria-expanded': 'false',
      on: {
        click: guarded(async () => {
          const visible = !$extra.prop('hidden');
          $extra.text(visible ? '' : (await read()).extra).prop('hidden', visible);
          $extraToggle.text(visible ? 'Ek bilgiyi göster' : 'Ek bilgiyi gizle').attr('aria-expanded', String(!visible));
        }),
      },
    });

    return el('li.secret', { 'data-id': row.id },
      el('div.secret-head', {},
        tile(kindIcon),
        el('div.secret-title', {},
          el('strong', { text: row.title }),
          el('div.secret-meta', {}, el('span', { text: kind }),
            row.url && (url ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: row.url }) : el('span', { text: row.url })),
            detail?.hasExtra && $extraToggle))),
      detail?.error && el('p.form-error', { text: detail.error }),
      (detail?.username || detail?.hasPassword) && el('dl.secret-fields', {},
        detail.username && el('div.username', {}, el('dt', { text: 'Kullanıcı' }), el('dd', {}, el('code.secret-value', { text: detail.username }),
          iconButton('Kullanıcı adını kopyala', 'copy', () => copy(detail.username, 'Kullanıcı adı kopyalandı.')))),
        detail.hasPassword && el('div.password', {}, el('dt', { text: 'Şifre' }), el('dd', {}, $password, toggle,
          iconButton('Şifreyi kopyala', 'copy', guarded(async () => copy((await read()).password, 'Şifre kopyalandı.')))))),
      detail && el('div.secret-actions', {},
        !detail.error && iconButton('Düzenle', 'edit', guarded(async () => edit(context, { ...row, ...(await read()) }))),
        iconButton('Sil', 'trash', guarded(() => remove(context, row)))),
      detail?.hasExtra && $extra);
  }

  function edit({ ws, project, rerender }, secret) {
    const $title = el('input', { type: 'text', val: secret?.title ?? '', maxlength: 200, placeholder: 'Test ortamı yönetim paneli' });
    const $kind = select(KINDS, secret?.kind ?? 'web');
    const $url = el('input', { type: 'text', val: secret?.url ?? '', spellcheck: 'false' });
    const $username = el('input', { type: 'text', val: secret?.username ?? '', autocomplete: 'off', spellcheck: 'false' });
    const $password = el('input', { type: 'password', val: secret?.password ?? '', autocomplete: 'new-password', spellcheck: 'false' });
    const $extra = el('textarea', { rows: 4, val: secret?.extra ?? '', spellcheck: 'false' });
    const toggle = iconButton('Şifreyi göster', 'eye', () => {
      const hidden = $password.attr('type') === 'password';
      $password.attr('type', hidden ? 'text' : 'password');
      toggle.empty().append(icon(hidden ? 'eye-off' : 'eye'));
    });

    const { $dialog } = modal({
      title: secret ? 'Kaydı düzenle' : 'Yeni kayıt',
      body: [
        el('div.field-row', {}, field('Başlık', $title), field('Tür', $kind)),
        field('Adres veya sunucu', $url, 'Başlık ve adres aranabilsin diye şifrelenmez.'),
        el('fieldset', {},
          el('legend.hue-red', {}, icon('lock'), 'Şifreli alanlar'),
          field('Kullanıcı adı', $username),
          el('div.with-button', {}, field('Şifre', $password), toggle),
          field('Ek bilgi', $extra, 'Bağlantı dizesi, API anahtarı, kurtarma kodu gibi.')),
      ],
      submit: 'Kaydet',
      onSubmit: async () => {
        const title = $title.val().trim();
        if (!title) throw new WN.UserError('Başlık yazın.');
        const id = secret?.id ?? ws.repo.newSecretId();
        const encrypted = await ws.vault.encrypt(id, { username: $username.val(), password: $password.val(), extra: $extra.val() });
        ws.repo.saveSecret({ id, projectId: project.id, title, kind: $kind.val(), url: $url.val().trim(), ...encrypted });
        await ws.save();
        rerender({ secretId: id });
      },
    });
    $dialog.attr('data-secret', ''); // kasa kilitlenince kapanır
  }

  async function remove({ ws, rerender }, row) {
    const accepted = await confirm({
      title: 'Kayıt silinsin mi?', text: `"${row.title}" kaydı silinir. Yalnızca yedekten geri getirilebilir.`, submit: 'Kaydı sil',
    });
    if (!accepted) return;
    ws.repo.deleteSecret(row.id);
    await ws.save();
    rerender();
  }

  WN.views.secrets = { render, kindOf };
})(window.WN);
