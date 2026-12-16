/* Açılış ekranı: klasör seçme, son çalışma alanları ve yeni çalışma alanı kurulumu. */
(function (WN, $) {
  'use strict';

  const { t } = WN;
  const { el, icon, button, iconButton, field, reportError } = WN.ui;

  const FACTS = [
    ['folder', t('Dosyalarınız yerinde kalır'), t('Proje klasörleriniz yalnızca okunur; taşınmaz, değiştirilmez.')],
    ['lock', t('Şifreler ana parolanızla korunur'), t('Kullanıcı adı, şifre ve ek bilgi AES-256 ile şifrelenir.')],
    ['shield', t('İnternete bağlanmaz'), t('Kayıtlar seçtiğiniz klasörde durur, hiçbir adrese gönderilmez.')],
  ];

  const STAY_KEY = 'worknote.start'; // dil bu ekranda değişince sayfa yenilenir; son çalışma alanı kendiliğinden açılmasın

  /** Dil seçimi; yazılmakta olan bir şey yokken gösterilir. */
  function languages() {
    return el('div.languages', { role: 'group', 'aria-label': t('Dil (Language)') }, WN.languages.map(([key, name]) => el('button.link', {
      type: 'button', lang: key, text: name, 'aria-pressed': String(key === WN.language),
      on: { click: () => { if (key !== WN.language) { sessionStorage.setItem(STAY_KEY, '1'); WN.setLanguage(key); } } },
    })));
  }

  /** İlk açılışta, seçilecek klasörün uygulamada neye dönüşeceğini gösterir. */
  function folderTree() {
    const line = (iconName, name, note) => [icon(iconName), el('span', { text: name }), el('small', { text: note })];
    return el('ul.tree', { 'aria-label': t('Örnek klasör yapısı') },
      el('li', {}, line('folder', t('Projelerim'), t('seçeceğiniz ana klasör'))),
      el('ul', {},
        el('li', {}, line('folder', t('Proje A'), t('bir proje'))),
        el('li', {}, line('folder', t('Proje B'), t('bir proje'))),
        el('li.data', {}, line('database', '.worknote', t('notlar ve şifreler, WorkNote oluşturur')))));
  }

  function page(...content) {
    $('#app').empty().append(el('main.start', {},
      el('div.start-side', {},
        el('div.brand', {}, icon('logo'), el('span', { text: 'WorkNote' })),
        el('p.start-lead', { text: t('Proje klasörlerinizi tek ekranda toplayan iş, not ve şifre defteri.') }),
        el('ul.facts', {}, FACTS.map(([iconName, title, text]) => el('li', {}, el('span.fact-icon', {}, icon(iconName)),
          el('div', {}, el('strong', { text: title }), el('p', { text })))))),
      el('div.start-main', {}, el('div.start-card', {}, content))));
  }

  function unsupported() {
    page(
      languages(),
      el('h1', { text: t('Bu tarayıcı desteklenmiyor') }),
      el('p', { text: t('WorkNote, klasörlerinize erişmek için yalnızca Microsoft Edge ve Google Chrome\'da bulunan bir özelliği kullanır. Dosyayı bu tarayıcılardan biriyle açın.') }),
      el('p.hint', { text: t('Edge veya Chrome kullandığınız halde bu ekranı görüyorsanız, kurum politikası dosya sistemi erişimini kapatmış olabilir.') }));
  }

  async function render() {
    if (!WN.files.supported()) { unsupported(); return; }
    const recents = await WN.recents.all().catch((error) => { console.error(error); return []; });

    const $list = recents.length ? el('section.recents', {},
      el('h2', { text: t('Son çalışma alanları') }),
      el('ul', {}, recents.map((row) => el('li', {},
        el('button.recent', { type: 'button', on: { click: () => openHandle(row.handle) } },
          row.logo ? WN.logo.mark(row.logo) : icon('folder'),
          el('span.recent-text', {}, el('strong', { text: row.name }), el('small', { text: `${row.handle.name} · ${WN.formatRelative(row.openedAt)}`, title: WN.formatDate(row.openedAt) })),
          icon('chevron')),
        iconButton(t('{name}: listeden kaldır', { name: row.name }), 'close', async () => { await WN.recents.forget(row.id); render(); }))))) : null;

    page(
      languages(),
      el('h1', { text: recents.length ? t('Çalışma alanını aç') : t('Proje klasörünüzü seçin') }),
      el('p', { text: t('Seçtiğiniz klasörün içindeki her alt klasör bir proje olarak görünür. Notlar ve şifreler aynı klasördeki .worknote dizinine yazılır.') }),
      $list ?? folderTree(),
      el('div.actions', {}, button(recents.length ? t('Başka klasör seç') : t('Klasör seç'), {
        icon: 'folder', variant: recents.length ? '' : 'primary', click: pick,
      })));
  }

  async function pick() {
    try {
      const handle = await WN.files.pickDirectory();
      if (handle) await openHandle(handle);
    } catch (error) {
      reportError(error);
    }
  }

  async function openHandle(handle) {
    try {
      if (!(await WN.files.ensurePermission(handle))) {
        throw new WN.UserError(t('Klasöre okuma ve yazma izni verilmedi. Devam etmek için izin verin.'));
      }
      if (handle.name === WN.Workspace.DATA_DIR) {
        throw new WN.UserError(t('Bu, WorkNote\'un veri klasörü. Bir üstündeki proje klasörünü seçin.'));
      }
      if (await WN.Workspace.exists(handle)) await enter(handle, await WN.Workspace.open(handle));
      else await setup(handle);
    } catch (error) {
      reportError(error);
    }
  }

  async function enter(handle, workspace) {
    let recent = null;
    try {
      recent = await WN.recents.remember(handle, workspace.repo.setting('name'), workspace.repo.setting('logo'));
    } catch (error) {
      console.warn('Son çalışma alanı kaydedilemedi:', error);
    }
    WN.shell.mount(workspace, recent);
  }

  async function setup(handle) {
    const ignored = new WN.Repository(await WN.Database.open(null)).ignoredFolders();
    const folders = await WN.Workspace.projectFolders(handle, ignored);

    const $name = el('input', { type: 'text', val: handle.name, maxlength: 80 });
    const $path = el('input', { type: 'text', placeholder: `C:\\...\\${handle.name}`, spellcheck: 'false' });
    const $password = el('input', { type: 'password', autocomplete: 'new-password' });
    const $repeat = el('input', { type: 'password', autocomplete: 'new-password' });
    const $error = el('p.form-error', { role: 'alert' });
    const $submit = button(t('Çalışma alanını oluştur'), { variant: 'primary', type: 'submit' });

    const found = { count: folders.length, names: folders.slice(0, 8).join(', ') };
    const summary = !folders.length ? t('Bu klasörde henüz alt klasör yok. Projelerinizi uygulama içinden ekleyebilirsiniz.')
      : folders.length > 8 ? t('{count} klasör bulundu: {names} ve diğerleri.', found) : t('{count} klasör bulundu: {names}.', found);

    const $form = el('form', { novalidate: true },
      field(t('Çalışma alanı adı'), $name),
      field(t('Klasörün tam yolu (isteğe bağlı)'), $path, t('Tarayıcı tam yolu göremez. Yazarsanız "Yolu kopyala" düğmesi Windows\'ta doğrudan açılabilen yolu verir.')),
      el('fieldset', {},
        el('legend', { text: t('Şifre kasası') }),
        el('p.hint', { text: t('Şifreler bu ana parolayla şifrelenir. Parola hiçbir yere kaydedilmez; unutulursa kayıtlı şifreler geri getirilemez. Boş bırakıp sonra da kurabilirsiniz.') }),
        field(t('Ana parola'), $password, t('En az {count} karakter.', { count: WN.Vault.MIN_PASSWORD })),
        field(t('Ana parola (tekrar)'), $repeat)),
      $error,
      el('div.actions', {}, $submit, button(t('Geri'), { click: render })));

    $form.on('submit', async (event) => {
      event.preventDefault();
      const password = $password.val();
      const problem = password || $repeat.val() ? WN.Vault.validate(password, $repeat.val()) : null;
      if (problem) { $error.text(problem); return; }
      $error.text('');
      $submit.prop('disabled', true);
      try {
        const workspace = await WN.Workspace.create(handle, {
          name: $name.val().trim() || handle.name, rootPath: $path.val().trim().replace(/^"|"$/g, ''), password,
        });
        await enter(handle, workspace);
      } catch (error) {
        console.error(error);
        $error.text(WN.errorText(error));
        $submit.prop('disabled', false);
      }
    });

    page(el('h1', { text: t('Yeni çalışma alanı') }), el('p', { text: summary }), $form);
    $name.trigger('focus');
  }

  /** Tarayıcı izni hâlâ hatırlıyorsa son çalışma alanını sormadan açar. */
  async function resume() {
    if (!WN.files.supported()) { unsupported(); return; }
    const stay = sessionStorage.getItem(STAY_KEY);
    sessionStorage.removeItem(STAY_KEY);
    try {
      const [last] = await WN.recents.all();
      if (last && !stay && await WN.files.hasPermission(last.handle) && await WN.Workspace.exists(last.handle)) {
        await enter(last.handle, await WN.Workspace.open(last.handle));
        return;
      }
    } catch (error) {
      console.warn('Son çalışma alanı otomatik açılamadı:', error);
    }
    await render();
  }

  WN.start = { render, resume };
})(window.WN, window.jQuery);
