/* Açılış ekranı: klasör seçme, son çalışma alanları ve yeni çalışma alanı kurulumu. */
(function (WN, $) {
  'use strict';

  const { el, icon, scene, button, iconButton, field, tile, reportError } = WN.ui;

  const FACTS = [
    ['folder', 'Dosyalarınız yerinde kalır', 'Proje klasörleriniz yalnızca okunur; taşınmaz, değiştirilmez.'],
    ['lock', 'Şifreler ana parolanızla korunur', 'Kullanıcı adı, şifre ve ek bilgi AES-256 ile şifrelenir.'],
    ['shield', 'İnternete bağlanmaz', 'Kayıtlar seçtiğiniz klasörde durur, hiçbir adrese gönderilmez.'],
  ];

  /** İlk açılışta, seçilecek klasörün uygulamada neye dönüşeceğini gösterir. */
  function folderTree() {
    const line = (iconName, name, note) => [icon(iconName), el('span', { text: name }), el('small', { text: note })];
    return el('ul.tree', { 'aria-label': 'Örnek klasör yapısı' },
      el('li', {}, line('folder', 'Projelerim', 'seçeceğiniz ana klasör')),
      el('ul', {},
        el('li', {}, line('folder', 'Proje A', 'bir proje')),
        el('li', {}, line('folder', 'Proje B', 'bir proje')),
        el('li.data', {}, line('database', '.worknote', 'notlar ve şifreler, WorkNote oluşturur'))));
  }

  function page(...content) {
    $('#app').empty().append(el('main.start', {},
      el('div.start-side.hue-red', {},
        el('div.brand', {}, icon('logo'), el('span', { text: 'WorkNote' })),
        scene('desk'),
        el('p.start-lead', { text: 'Proje klasörlerinizi tek ekranda toplayan iş, not ve şifre defteri.' }),
        el('ul.facts', {}, FACTS.map(([iconName, title, text]) => el('li', {}, tile(iconName),
          el('div', {}, el('strong', { text: title }), el('p', { text })))))),
      el('div.start-main', {}, el('div.start-card', {}, content))));
  }

  function unsupported() {
    page(
      el('h1', { text: 'Bu tarayıcı desteklenmiyor' }),
      el('p', { text: 'WorkNote, klasörlerinize erişmek için yalnızca Microsoft Edge ve Google Chrome\'da bulunan bir özelliği kullanır. Dosyayı bu tarayıcılardan biriyle açın.' }),
      el('p.hint', { text: 'Edge veya Chrome kullandığınız halde bu ekranı görüyorsanız, kurum politikası dosya sistemi erişimini kapatmış olabilir.' }));
  }

  async function render() {
    if (!WN.files.supported()) { unsupported(); return; }
    const recents = await WN.recents.all().catch((error) => { console.error(error); return []; });

    const $list = recents.length ? el('section.recents', {},
      el('h2', { text: 'Son çalışma alanları' }),
      el('ul', {}, recents.map((row) => el('li', {},
        el('button.recent', { type: 'button', on: { click: () => openHandle(row.handle) } },
          row.logo ? WN.logo.mark(row.logo) : tile('folder'),
          el('span.recent-text', {}, el('strong', { text: row.name }), el('small', { text: `${row.handle.name} · ${WN.formatRelative(row.openedAt)}`, title: WN.formatDate(row.openedAt) })),
          icon('chevron')),
        iconButton(`${row.name}: listeden kaldır`, 'close', async () => { await WN.recents.forget(row.id); render(); }))))) : null;

    page(
      el('h1', { text: recents.length ? 'Çalışma alanını aç' : 'Proje klasörünüzü seçin' }),
      el('p', { text: 'Seçtiğiniz klasörün içindeki her alt klasör bir proje olarak görünür. Notlar ve şifreler aynı klasördeki .worknote dizinine yazılır.' }),
      $list ?? folderTree(),
      el('div.actions', {}, button(recents.length ? 'Başka klasör seç' : 'Klasör seç', {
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
        throw new WN.UserError('Klasöre okuma ve yazma izni verilmedi. Devam etmek için izin verin.');
      }
      if (handle.name === WN.Workspace.DATA_DIR) {
        throw new WN.UserError('Bu, WorkNote\'un veri klasörü. Bir üstündeki proje klasörünü seçin.');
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
    const $submit = button('Çalışma alanını oluştur', { variant: 'primary', type: 'submit' });

    const shown = folders.slice(0, 8).join(', ');
    const summary = folders.length
      ? `${folders.length} klasör bulundu: ${shown}${folders.length > 8 ? ' ve diğerleri' : ''}.`
      : 'Bu klasörde henüz alt klasör yok. Projelerinizi uygulama içinden ekleyebilirsiniz.';

    const $form = el('form', { novalidate: true },
      field('Çalışma alanı adı', $name),
      field('Klasörün tam yolu (isteğe bağlı)', $path, 'Tarayıcı tam yolu göremez. Yazarsanız "Yolu kopyala" düğmesi Windows\'ta doğrudan açılabilen yolu verir.'),
      el('fieldset', {},
        el('legend.hue-red', {}, icon('lock'), 'Şifre kasası'),
        el('p.hint', { text: 'Şifreler bu ana parolayla şifrelenir. Parola hiçbir yere kaydedilmez; unutulursa kayıtlı şifreler geri getirilemez. Boş bırakıp sonra da kurabilirsiniz.' }),
        field('Ana parola', $password, `En az ${WN.Vault.MIN_PASSWORD} karakter.`),
        field('Ana parola (tekrar)', $repeat)),
      $error,
      el('div.actions', {}, $submit, button('Geri', { click: render })));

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

    page(el('h1', { text: 'Yeni çalışma alanı' }), el('p', { text: summary }), $form);
    $name.trigger('focus');
  }

  /** Tarayıcı izni hâlâ hatırlıyorsa son çalışma alanını sormadan açar. */
  async function resume() {
    if (!WN.files.supported()) { unsupported(); return; }
    try {
      const [last] = await WN.recents.all();
      if (last && await WN.files.hasPermission(last.handle) && await WN.Workspace.exists(last.handle)) {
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
