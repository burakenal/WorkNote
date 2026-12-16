# WorkNote

Proje klasörlerinizi tek ekranda toplayan iş, not ve şifre defteri. Kurulum, sunucu ve internet gerektirmez: tek bir HTML dosyasıdır, veriler seçtiğiniz klasördeki SQLite dosyasında durur.

## Kullanım

1. `WorkNote.cmd` dosyasına çift tıklayın. Önce [yeni sürüme bakar](#güncelleme), sonra `dist/WorkNote.html` sayfasını varsayılan tarayıcıda açar. Sayfa Microsoft Edge veya Google Chrome ister; varsayılanınız başkaysa `dist/WorkNote.html` dosyasını bunlardan biriyle açın.
2. **Klasör seç** ile projelerinizin bulunduğu ana klasörü gösterin ve okuma/yazma izni verin.
3. Bir ana parola belirleyin (isterseniz sonra). Ana klasörün içindeki her alt klasör bir proje olur.

Sonraki açılışlarda ana klasör **Son çalışma alanları** listesinde çıkar. Tarayıcı izni yeniden sorabilir.

Uygulama **Özet** sayfasıyla açılır; sayfayı yenilerseniz kaldığınız yere döner. Özet'te şunlar bulunur:

- Proje, açık iş, not, bilgi kaydı ve dosya sayıları
- Projelerin duruma göre dağılımı (halka grafik) ve son 12 haftada eklenen not ve bilgi kayıtları
- Dikkat isteyenler: klasörü bulunamayan projeler, kurulmamış kasa, son tarihi geçen işler, bir yıldır güncellenmeyen bilgi kayıtları, geliştirmede ya da testte olup 90 gündür kayıt girilmeyen projeler
- Projeler: kart olarak, sağ üstteki düğmeyle sıralanabilir tablo olarak. Seçiminiz tarayıcıda kalır. Karttaki sayıya basınca projenin o sekmesi açılır.
- Son düzenlenen notlar

Arşivdeki projeler Özet'e katılmaz.

Renkler her ekranda aynı anlama gelir: iş ve not koyu gri, bilgi kaydı kırmızı, dosya açık gridir; geciken, bekleyen ve dikkat isteyen de kırmızıdır. Projenin rengi durumundan gelir: süren koyu gri, canlıdaki ve bekleyen kırmızı, biten açık gri. Kapağın deseni kendiliğinden verilir, değişmez.

### Güncelleme

WorkNote'u GitHub'dan aldıysanız `WorkNote.cmd` ile açın; masaüstüne kısayolunu koyabilirsiniz. Her açılışta GitHub'a bakar, yeni sürüm varsa değişiklikleri listeler, indirir ve sayfayı açar. Bilgisayarda git kurulu olmalıdır.

- WorkNote açıkken **Ayarlar > Hakkında > Yeni sürüme bak** düğmesi de aynı işi yapar. Tarayıcı WorkNote'un açılmasına izin ister; güncelleme bitince sayfa kendiliğinden yenilenir, kasa açıksa açık kalır.
- Düğme, `WorkNote.cmd` bir kez çift tıklanarak çalıştırıldıktan sonra çalışır. Klasörü taşırsanız bir kez daha çift tıklayın.
- Bağlantı yoksa ya da güncelleme yapılamazsa nedenini yazar ve eldeki sürümle devam eder.
- `dist/WorkNote.html` bu bilgisayarda değişmişse `git pull` durur ve eski sayfa kalır. `WorkNote.cmd` bu dosyadaki değişikliği atıp yenisini alır; başka dosyalardaki değişikliklere dokunmaz.
- Klasörde GitHub'a gönderilmemiş commit varsa ve GitHub'da da yenisi varsa güncellemez; önce `git pull` ile birleştirin.
- **Yeni sürüm uyarısı:** **Ayarlar > Hakkında > Yeni sürüm uyarısı** satırından `WorkNote.cmd` dosyasının bulunduğu klasörü bir kez seçin. GitHub'a yeni sürüm gelince sayfanın sağ altında değişiklikler ve **Güncelle** düğmesi görünür. Kapatırsanız daha yeni bir sürüme kadar çıkmaz.
- Uyarı için GitHub'a Windows bakar: `WorkNote.cmd` ilk çift tıklamada `WorkNote-<kullanıcı>` adlı bir zamanlanmış görev kurar. Görev yarım saatte bir yalnızca `git fetch` çalıştırır, dosyalarınızı değiştirmez. İnternet yokken ve dizüstü pildeyken bakmaz. Son bakışın zamanı aynı satırda yazar.
- Tarayıcı klasör için yeniden izin isterse sayfa bunu söyler; **İzin ver** deyin.
- Güncellemeden önce açık kalan sekme, yeni sürüm inince ya da başka sekmede açılınca uyarır. Sekmeyi yenileyin.
- Elinizdeki sürümün tarihi **Ayarlar > Hakkında** bölümündedir.

### Dil

Arayüz Türkçe ve İngilizcedir. Dili **Ayarlar > Genel > Dil** alanından ya da açılış ekranının sağ üstünden seçin; ilk açılışta Türkçedir.

- Seçim tarayıcıda kalır, çalışma alanıyla taşınmaz. Aynı çalışma alanını biri Türkçe, biri İngilizce kullanabilir.
- Yazdığınız kayıtlar çevrilmez; not şablonları ve ortam adları da buna dahildir. Yeni çalışma alanının hazır şablonları, kurulduğu andaki dilde gelir.
- Tarih seçme kutularının biçimi tarayıcının dilinden gelir.

### İşler ve Bugün

Her projenin bir **İşler** sekmesi vardır. Yeni işi üstteki kutuya yazıp Enter'a basın; son tarih, öncelik, talep numarası ve ayrıntı için işin adına tıklayın.

- Kutuyu işaretleyince iş biter, işareti kaldırınca **Yapılacak** durumuna döner. Durum sağdaki listeden de değişir.
- **Bekliyor** seçilince kimden ne beklendiği sorulur.
- İşin üzerine gelince **dal adını** ve **commit başlığını** kopyalayan iki düğme çıkar: `feature/1432-giris-ekrani-acilmiyor` ve `Giriş ekranı açılmıyor (#1432)`. İş penceresinde ikisi de yazdıkça görünür, kaydetmeden kopyalanır.
- **Talep no** boşsa numara talep linkinden alınır (`…/browse/PORTAL-12`, `…/issues/1432`, `…?workitem=1432`). Numarası olmayan işte adlar yalnızca işin adından oluşur.
- İş penceresinde, başlığında talep numarası geçen commit'ler de görünür. Bunun için projenin [kaynak klasörü](#kaynak-klasörü) seçilmiş olmalıdır; yalnızca bu bilgisayarda yapılan commit'ler listelenir. `#` olmadan yazılan bir ve iki haneli sayılar numara sayılmaz.
- Biçimler **Ayarlar > İşler**'den değişir; `{no}` talep numarası, `{başlık}` işin adıdır. Commit başlığını `#` ile başlatmayın: git, mesajı düzenleyicide açınca bu satırı yorum sayıp siler.
- **Ctrl+I** her ekrandan yeni iş açar. Açık notunuz kaydedilmemişse de olduğu gibi kalır.

Menüdeki **Bugün** sayfası bütün projelerin açık işlerini tek listede toplar: geciken, bugün, devam eden, bekleyen, sonraki, tarihi olmayan ve bugün biten. Her iş uyduğu ilk grupta bir kez görünür. Menüdeki sayı, geciken ve bugün bitmesi gereken işlerdir. Üstteki sayaçlara basınca o gruba inilir; **Bugün biten**, geciken ve bugünkü işlerden kaçının bittiğini gösterir. Arşivdeki projelerin işleri bu sayfaya girmez.

**Yemek** kartı günün menüsünü gösterir. Oklar menüsü olan günler arasında gezer, takvimden başka gün de seçilir. Sayfa ağa bağlanmadığı için listeyi siz alırsınız: karttaki düğmeyle açılan pencereden portaldaki [Yemek Listesi](https://turkkizilayi.sharepoint.com/sites/bizkizilay/Sayfalar/Yemekler.aspx) sayfasına gidin, Ctrl+A ve Ctrl+C ile kopyalayıp pencereye yapıştırın. Portal kaç gün yayımladıysa hepsi alınır; yeni liste aynı günlerin eskisinin yerine geçer. Kopyalanan sayfanın geri kalanı saklanmaz.

Hatırlatma bildirimi yoktur; geciken işler uygulama açıkken Bugün ve Özet sayfalarında görünür.

### Günlük

Menüdeki **Günlük** sayfası haftayı gün gün gösterir. Yayınlar, biten işler, eklenen ve değişen notlar, commit'ler kendiliğinden gelir; toplantı gibi eksik kalanları üstteki kutudan siz eklersiniz. Kaydı düzeltmek ya da silmek için üzerine tıklayın. Üstteki şerit haftanın yedi gününü kayıt sayısıyla özetler, türler üzerine gelince görünür; güne basınca o günün kayıtlarına inilir.

- **Dün / bugün** kısa durum metnini, **Haftalık rapor** gösterilen haftanın raporunu hazırlar. Metni kopyalamadan önce görür ve düzeltebilirsiniz. Commit'ler ve not başlıkları isteğe bağlıdır.
- "Dün", son bir haftada kayıt olan en yakın gündür; pazartesi günü cuma gelir.
- Arşivdeki projelerin geçmiş kayıtları Günlük'te kalır.

### Ortamlar ve yayınlar

Projenin **Özet** sekmesindeki **Ortamlar** kartında test, canlı gibi ortamlar durur: adresi, sunucusu, ilgili bilgi kayıtları ve yayındaki sürüm.

- **Ortam ekle** ile yeni ortam açın. Bilgi kayıtları **Bilgiler** sekmesindekilerden seçilir; kaydın kendi penceresindeki **Ortam** alanından da bağlanabilir, yeni ortam da oradan eklenebilir. Karttaki ada basınca o kayıt açılır. Kullanıcı adı ve şifre yalnızca kasada durur.
- Yeni sürümü yayınlayınca ortamın kartında **Yayın ekle**'ye basın: sürüm, gün ve isterseniz neler değiştiği. Yayın, Günlük'e ve raporlara kendiliğinden girer. Yayını WorkNote yapmaz, yalnızca kaydını tutar.
- Yayın penceresindeki **Yapılanlardan seç**, aynı ortamdaki önceki yayından beri biten işleri ve commit'leri listeler; seçtikleriniz "Neler değişti?" alanına satır satır eklenir. Commit'ler [kaynak klasörü](#kaynak-klasörü) seçilmişse görünür ve yalnızca bu bilgisayarda yapılanlardır; henüz yayınlanmamış dallardakiler de listeye girer, onları seçmeyin.
- Yayın notunda geçen iş ve commit, raporda aynı projenin altında ayrıca yazılmaz.
- **Yayın geçmişi** bütün ortamların yayınlarını listeler; düzeltmek ya da silmek için sürüme tıklayın. Ortam silinse de yayınları geçmişte ve Günlük'te kalır.
- Ortamlar ve yayınlar Ctrl+K aramasında da çıkar.

### Bilgi kaydı türleri

**Bilgiler** sekmesinde kayıt eklerken seçtiğiniz **Tür**, penceredeki alanları, adlarını ve örnekleri değiştirir.

| Tür | Türe özel alanlar |
| --- | --- |
| Veritabanı | Veritabanı adı |
| Sunucu, VPN | Etki alanı |
| Redis | Veritabanı numarası |
| RabbitMQ | Virtual host, yönetim paneli |
| Elasticsearch | Yönetim paneli |
| Dosya depolama (S3) | Bucket, yönetim paneli; kullanıcı adı ve şifre yerine erişim anahtarı ve gizli anahtar |
| E-posta (SMTP) | Gönderen adresi |
| FTP / SFTP | Klasör |
| API anahtarı | Kullanıcı adı ve şifre yerine istemci kimliği ve API anahtarı |
| Web girişi, Diğer | Yok |

- Türe özel alanlar da şifrelenir; kasa açıkken listede kaydın altında görünür.
- Türü değiştirince dolu alanlar yerinde kalır. Yeni türde gerekmeyen bilgiyi siz silersiniz.
- **Ek alanlar**, ad ve değerden oluşan satırlardır; **Alan ekle** ile istediğiniz kadar ekleyin. Değer, SSH anahtarı gibi birden çok satırlı metin olabilir. Adlar da değerler de şifrelenir.
- **Ek bilgi** serbest metindir. Listede **Ek bilgiyi göster**'e basınca ek alanlarla birlikte açılır; her biri kendi düğmesiyle kopyalanır.

### Bilgiler listesini süzmek

**Bilgiler** sekmesinin üstündeki kutu ve listeler kayıtları süzer; üçü birlikte de kullanılabilir.

- Kutu ad, adres, tür ve ortamda arar; kasa açıkken kullanıcı adında ve türe özel alanlarda da arar. Şifre, ek alanlar ve ek bilgide aramaz.
- **Tüm ortamlar** ve **Tüm türler** listeleri, projede birden çok seçenek varsa görünür. Ortama bağlanmamış kayıtlar için **Ortamı olmayanlar**'ı seçin.
- Filtre sekme değişince korunur, başka projeye geçince sıfırlanır. Yeni kaydettiğiniz kayıt filtreye uymuyorsa filtre kalkar ki kayıt görünsün.

### Komutlar ve SQL

Projenin **Özet** sekmesindeki **Komutlar** kartı, sık kullandığınız komutları ve SQL sorgularını saklar. Her projede kullandıklarınızı **Genel** altına ekleyin.

- Sağdaki simge metni kopyalar; adına basınca tam metni açılır ve düzenlenir. WorkNote komutu çalıştırmaz.
- Ctrl+K araması komutların adında ve metninde de arar. Bulunan komuta basınca metni projeye gitmeden kopyalanır; sağındaki ok komutu projesinde açar.
- Komutlar şifrelenmez. Parola geçen bağlantı cümlelerini **Bilgiler** sekmesine kaydedin.

### Onay kutuları ve not şablonları

Not düz metindir; satır başındaki ☐ ve ☑ işaretleri onay kutusu olarak çalışır.

- **Onay kutusu** düğmesi bulunduğunuz ya da seçtiğiniz satırlara kutu koyar, ikinci basışta kaldırır. Satır başına `[]` ve boşluk yazmak da aynı işi görür.
- Kutuya tıklayarak ya da o satırdayken Ctrl+Enter ile işaretleyin. Kayıtlı bir notta yalnızca kutuyu işaretlediyseniz not kendiliğinden kaydedilir.
- Enter yeni kutu açar, boş kutuda Enter listeyi bitirir. Not listesinde `3/5` gibi ilerleme görünür.

**Yeni not**'un yanındaki simge şablonları açar: toplantı, yayın kontrolü ve hata incelemesi hazır gelir. Hepsini değiştirebilir, silebilir, kendi şablonunuzu ekleyebilirsiniz; açık bir notu **Şablon olarak kaydet** ile de şablona çevirebilirsiniz. Şablonlar bütün projelerde aynıdır; `{tarih}` ve `{proje}` (ya da `{date}` ve `{project}`) yeni notta kendiliğinden dolar.

### Kaynak klasörü

Kaynak kod, çalışma alanından başka bir yerde durabilir. Her projenin klasörünü ayrı seçersiniz: projenin **Özet** sekmesindeki **Kaynak kod** kartından, **Düzenle** penceresinden ya da proje oluştururken. **Seçilmeyen projede hiçbir klasör okunmaz**; proje klasörü de kaynak sayılmaz.

- Seçilen klasörün kendisindeki ve bir alt düzeyindeki git depoları bulunur. Kart, etkin dalı, bu kopyada yapılan son commit'i ve push edilmemiş commit sayısını gösterir.
- **Push edilmemiş commit'ler** karttan başka **Bugün** sayfasında da proje proje görünür; projeye basınca kart açılır. Hiçbir uzak dalda olmayan commit'ler sayılır (`git log --branches --not --remotes`). WorkNote sunucuya bağlanmaz: uzak deponun son `push`, `fetch` ya da `pull` anındaki hâlini esas alır. Uzak deposu olmayan depolar, sunucuda silinmiş dallar ve 30 gündür commit almayan, etkin olmayan dallar sayılmaz.
- **VS Code'da aç** klasörü ya da içindeki tek bir depoyu VS Code'da açar. Tarayıcı klasörün tam yolunu bildirmediği için yolu ilk seferde siz yapıştırırsınız. Yol da tarayıcıda kalır; klasörü değiştirince yeniden sorulur. VS Code kurulu olmalıdır, tarayıcı açmadan önce onay isteyebilir.
- Yalnızca `.git` klasörü okunur: dallar, ayar dosyasındaki uzak dal eşleşmeleri, işlem günlüğü ve commit'lerin tarihi ile üst commit'leri. Kaynak dosyalarınızın içeriği okunmaz, klasöre bir şey yazılmaz, git çalıştırılmaz.
- Yalnızca bu bilgisayarda yapılan commit'ler görünür; `git pull` ile gelenler görünmez. git bu günlüğün eski satırlarını siler (varsayılan 90 gün), o günlerin commit'leri Günlük'ten de düşer.
- Seçim tarayıcıda saklanır, çalışma alanıyla taşınmaz. Çalışma alanını başka bilgisayarda açan kişi kendi klasörlerini seçer.
- Tarayıcı sonraki açılışta klasör için yeniden izin isteyebilir; Günlük'teki ya da karttaki **İzin ver** düğmesine basın.

### Projeler

Dar pencerede yan menü gizlenir; sol üstteki **Menü** düğmesiyle açılır. Notlar ve Dosyalar sekmelerinde önce liste görünür; seçtiğiniz not ya da dosya listenin yerini alır, geri okuyla listeye dönülür.

Menüdeki projeleri sürükleyerek istediğiniz sıraya koyun (Esc geri alır). Klavyede projeye gelip Alt+↑ ya da Alt+↓ tuşlarına basın.

- Sabitlenen projeler üstte kalır ve kendi içinde sıralanır; sürüklenen proje öbür gruba geçmez. Sabitlemek için **Düzenle > Listenin başına sabitle** seçeneğini kullanın.
- Sıra çalışma alanına kaydedilir. Yeni projeler ve sabitlemesi değişenler, sıraladığınız listenin sonuna eklenir; hiç sıralamadığınız liste ada göre dizilir.

Bir projeye tıklayınca o projenin kendi **Özet** sekmesi açılır. En üstte linkler, ortamlar, komutlar ve kaynak kod, altında açık işler, notlar, bilgi kayıtları ve klasördeki son değişen dosyalar durur.

- **Link ekle** ile adres ve isterseniz başlık girin. Link yeni sekmede açılır; Ctrl+K aramasında da çıkar.
- Sırayı değiştirmek için linki sürükleyin (Esc geri alır). Klavyede linkin sağındaki tutamaca gelip ok tuşlarını kullanın.
- **Kayıtlardan seç**, projenin bilgi kayıtlarında ve notlarında geçen adresleri listeler; seçtikleriniz linklere kopyalanır.
- Düzenlemek veya silmek için linkin üzerine gelip kalem simgesine basın.

Notta geçen web adresleri, metnin altında tıklanabilir link olarak da görünür.

Her projenin bir durumu vardır: **Planlandı**, **Geliştirmede**, **Testte**, **Canlıda**, **Beklemede** veya **Tamamlandı**. Projede **Düzenle > Durum** alanından değiştirilir; durum, proje adının yanında ve Özet sayfasında görünür. Yeni projeler **Geliştirmede** olarak açılır.

Çalışma alanınıza logo eklemek için **Ayarlar > Genel > Logo** alanından bir görsel seçin (PNG, JPG, WebP veya SVG). Logo küçültülüp `worknote.db` içine kaydedilir; `WorkNote.html` dosyasına girmez.

Her projenin de kendi logosu olabilir: projede **Düzenle > Logo** alanından ya da **Yeni proje** penceresinden seçin. Logo proje adının yanında, menüde, Özet'te ve aramada klasör simgesinin yerine görünür. Menüde küçük durduğu için kare logo daha iyi okunur.

| Kısayol | İşlev |
| --- | --- |
| Ctrl+K | Tüm projelerde ara; Enter ilk sonucu açar, sonuç komutsa kopyalar |
| Ctrl+I | Yeni iş |
| Ctrl+S | Açık notu kaydet |
| Ctrl+Enter | Notta bulunulan satırın onay kutusunu işaretle |
| Alt+↑ / Alt+↓ | Menüde seçili projeyi yukarı ya da aşağı taşı |

## Başkasına vermek

Yalnızca `WorkNote.html` dosyasını gönderin. Bu kopya kendiliğinden güncellenmez; yeni sürümde dosyayı yeniden gönderin. Dosyanın içinde size ait hiçbir bilgi yoktur; alan kişi kendi klasörünü seçer ve kendi ana parolasını belirler.

Kendi ana klasörünüzü paylaşırken içindeki `.worknote` klasörünü göndermeyin: işleriniz, günlüğünüz ve notlarınız orada şifresiz durur.

## Veriler nerede

```
<ana klasör>/
  Proje A/
  Proje B/
  .worknote/
    worknote.db      projeler ve logoları, linkler, ortamlar, yayınlar, komutlar, işler, günlük kayıtları, notlar, not şablonları, şifreli kayıtlar
    index.json       dosya adı indeksi (silinirse yeniden oluşur)
    backups/         kayıttan önce alınan yedekler
```

- Proje dosyalarınız yalnızca okunur. WorkNote sadece `.worknote` içine yazar ve **Yeni proje** dediğinizde bir klasör açar.
- Her kayıttan önce yedek alınır. İş ve günlük kaydı ekleyip güncellerken ve projeleri sıralarken en çok yarım saatte bir alınır; yoksa sık kayıt eski yedekleri siler. Silmeden önce her zaman alınır.
- Son 20 yedek ile son 30 günün en yeni yedekleri saklanır. Geri yükleme: **Ayarlar > Yedekler**.
- Bir klasörün adını Windows'ta değiştirirseniz projede **Düzenle > Klasör** alanından yeni adı seçin.

## Güvenlik

| Şifrelenir | Şifrelenmez |
| --- | --- |
| Kullanıcı adı, şifre, türe özel alanlar, ek alanlar, ek bilgi | İşler, günlük kayıtları, notlar, not şablonları, linkler, ortamlar, yayınlar, komutlar, proje bilgileri, kayıt başlığı ve adresi, dosya adları |

- Şifreli alanlar AES-256-GCM ile korunur. Anahtar, ana paroladan PBKDF2-SHA256 (600.000 tur) ile türetilen bir anahtarla sarılır.
- **Ana parola unutulursa şifreler geri getirilemez.** Kurtarma yolu yoktur; yalnızca kasa sıfırlanabilir.
- Kasa bir oturum gibi çalışır: bir kez açınca sayfayı yenileseniz de açık kalır. Üstteki **Kasa açık** düğmesine basınca ya da çalışma alanından çıkınca kilitlenir. Bir süre işlem yapılmayınca kendiliğinden kilitlenmesini isterseniz süreyi **Ayarlar > Şifre kasası** bölümünden seçin.
- Oturum yalnızca o sekmeye aittir; yeni sekmede ana parola yeniden sorulur. Tarayıcı kapatılan sekmeyi geri açarsa (Ctrl+Shift+T ya da "kaldığın yerden devam et" ayarı) oturum da geri gelebilir.
- Kasa açıkken şifreleri çözen anahtar (ana parola değil) sekmenin oturum deposunda durur. Tarayıcı bunu kendi profil klasöründe tutabilir; ortak kullanılan bilgisayarda işiniz bitince kasayı kilitleyin.
- Sayfa hiçbir adrese bağlanamaz. Bunu tarayıcı, dosyanın içindeki güvenlik kuralıyla (CSP) uygular. Yeni sürüme bu yüzden sayfa değil, `WorkNote.cmd` bakar; o da GitHub'a git ile bağlanır.
- `WorkNote.cmd`, sayfadaki düğme onu çalıştırabilsin diye Windows'ta yalnızca sizin kullanıcınıza `worknote:` bağlantısını kaydeder (`HKCU\Software\Classes\worknote`). Bağlantıyı başka bir site de çağırabilir, ama adresten komuta hiçbir şey geçmez; yapılabilen tek şey güncellemedir. Kaldırmak için bu anahtarı silin; `WorkNote.cmd` çift tıklanınca yeniden oluşur.
- Zamanlanmış görevi Windows'un **Görev Zamanlayıcı**'sından silebilir ya da devre dışı bırakabilirsiniz; `WorkNote.cmd` çift tıklanınca yeniden kurulur.
- Kopyalanan şifre panoda kalır. Windows pano geçmişi (Win+V) açıksa orada da görünür.
- Klasörlerdeki metin dosyalarında duran eski şifreler korunmaz. Bunları Bilgiler sekmesine taşıyıp dosyadan silin.
- Ana parolayı değiştirmek eski yedekleri etkilemez; onlar eski parolayla açılır.

## Sınırlar

- Firefox ve Safari desteklenmez. Edge veya Chrome 123 ya da daha yeni olmalıdır.
- Word ve Excel dosyaları sayfada açılmaz. **Yolu kopyala** ile Dosya Gezgini'nden açın. Tam yol için Ayarlar'a ana klasörün yolunu bir kez yazın.
- Aynı ana klasör iki yerde birden açıksa son kayıt diğerini sessizce ezmez; hangi sürümün kalacağı sorulur. Birleştirme yapılmaz, bu yüzden ortak klasörde eşzamanlı çalışma için uygun değildir.

## Geliştirme

```
WorkNote.cmd    yeni sürümü denetler, indirir ve sayfayı açar; satır sonları CRLF kalmalıdır (.gitattributes)
src/js/core/    veri katmanı: naming (dal adı ve commit başlığı), vault, database, repository, workspace, files, gitobjects (git'in nesne deposu), git (commit'ler, push durumu ve bekleyen sürüm), journal (günlük ve raporlar), meals (yemek listesi), handles (son çalışma alanları, kaynak klasörleri, WorkNote'un klasörü)
src/js/ui/      ekranlar: start, shell, home (Özet), today (Bugün), meals (Yemek kartı), journal (Günlük), tasks (işler), source (kaynak klasörü), environments (ortamlar ve yayınlar), snippets (komutlar), overview (proje özeti ve linkler), notes, checklist (onay kutuları), templates (not şablonları), secrets, files, search, settings, update (güncelleme, yeni ve eski sürüm uyarısı); logo: çalışma alanı ve proje logoları, visual: sayfa başlığı, halka grafik ve ilerleme çubuğu
src/js/lang/    çeviriler: en (İngilizce). Türkçe metin kodun içindedir; dili core/i18n seçer
src/art/        hiç kaydı olmayan sekmelerdeki çizimler (SVG); renkleri app.css'teki hue-… sınıflarından alır, iki temaya da uyar
src/js/theme.js açık/koyu tema; sayfa çizilmeden önce <head> içinde çalışır
src/css/        stiller: Bootstrap'in üzerine renkler, yazı tipi ve yerleşim
build/          tek dosyada birleştirme, simge listesi (icons.mjs), çeviri denetimi (texts.mjs) ve CSP özetleri
tests/          uçtan uca test (kurulu Edge/Chrome ile)
```

```powershell
npm install
```

```powershell
npm test
```

`npm test` önce paketi üretir, sonra testleri çalıştırır. Yalnızca paket için `npm run build` yeterlidir.

- `dist/WorkNote.html` elle düzenlenmez; betik özeti tutmayacağı için tarayıcı çalıştırmaz.
- Ekranda görünen her metin `t('Kaydet')` biçiminde Türkçe yazılır, İngilizcesi `src/js/lang/en.js` dosyasına eklenir. Karşılığı olmayan, artık kullanılmayan ya da `{alan}`ları tutmayan metin derlemeyi durdurur. Çoğul ve aynı yazılıp farklı çevrilen metinler için `src/js/core/i18n.js` başındaki açıklamaya bakın.
- Şema değişikliği, `src/js/core/database.js` içindeki `MIGRATIONS` dizisinin sonuna yeni adım eklenerek yapılır. Eski veritabanları açılışta kendiliğinden yükseltilir.
- Bootstrap 5.3, Lucide simgeleri ve Figtree yazı tipi derlemede dosyanın içine gömülür; sayfa bunları internetten istemez. Yeni simge `build/icons.mjs` listesine eklenir.
- Sürüm numarası `package.json` dosyasından gelir. Sürümleri asıl ayıran, derleme zamanıdır (`worknote-build`); içerik değişmediyse yeniden derlemek bu zamanı ve dosyayı değiştirmez.
