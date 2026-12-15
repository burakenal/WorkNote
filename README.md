# WorkNote

Proje klasörlerinizi tek ekranda toplayan not ve şifre defteri. Kurulum, sunucu ve internet gerektirmez: tek bir HTML dosyasıdır, veriler seçtiğiniz klasördeki SQLite dosyasında durur.

## Kullanım

1. `dist/WorkNote.html` dosyasını Microsoft Edge veya Google Chrome ile açın.
2. **Klasör seç** ile projelerinizin bulunduğu ana klasörü gösterin ve okuma/yazma izni verin.
3. Bir ana parola belirleyin (isterseniz sonra). Ana klasörün içindeki her alt klasör bir proje olur.

Sonraki açılışlarda ana klasör **Son çalışma alanları** listesinde çıkar. Tarayıcı izni yeniden sorabilir.

Uygulama **Özet** sayfasıyla açılır; sayfayı yenilerseniz kaldığınız yere döner. Özet'te şunlar bulunur:

- Proje, not, şifre kaydı ve dosya sayıları; projelerin duruma göre dağılımı ve bu hafta eklenenler
- Son 12 haftada eklenen not ve şifreler
- Dikkat isteyenler: klasörü bulunamayan projeler, kurulmamış kasa, bir yıldır güncellenmeyen şifre kayıtları, 90 gündür kayıt girilmeyen aktif projeler
- Son düzenlenen notlar ve sıralanabilir proje tablosu

Arşivdeki projeler Özet'e katılmaz.

Çalışma alanınıza logo eklemek için **Ayarlar > Genel > Logo** alanından bir görsel seçin (PNG, JPG, WebP veya SVG). Logo küçültülüp `worknote.db` içine kaydedilir; `WorkNote.html` dosyasına girmez.

| Kısayol | İşlev |
| --- | --- |
| Ctrl+K | Tüm projelerde ara |
| Ctrl+S | Açık notu kaydet |

## Başkasına vermek

Yalnızca `WorkNote.html` dosyasını gönderin. Dosyanın içinde size ait hiçbir bilgi yoktur; alan kişi kendi klasörünü seçer ve kendi ana parolasını belirler.

Kendi ana klasörünüzü paylaşırken içindeki `.worknote` klasörünü göndermeyin: notlarınız orada şifresiz durur.

## Veriler nerede

```
<ana klasör>/
  Proje A/
  Proje B/
  .worknote/
    worknote.db      projeler, notlar, şifreli kayıtlar
    index.json       dosya adı indeksi (silinirse yeniden oluşur)
    backups/         her kayıttan önce alınan yedekler
```

- Proje dosyalarınız yalnızca okunur. WorkNote sadece `.worknote` içine yazar ve **Yeni proje** dediğinizde bir klasör açar.
- Son 20 yedek ile son 30 günün en yeni yedekleri saklanır. Geri yükleme: **Ayarlar > Yedekler**.
- Bir klasörün adını Windows'ta değiştirirseniz projede **Düzenle > Klasör** alanından yeni adı seçin.

## Güvenlik

| Şifrelenir | Şifrelenmez |
| --- | --- |
| Kullanıcı adı, şifre, ek bilgi | Notlar, proje bilgileri, kayıt başlığı ve adresi, dosya adları |

- Şifreli alanlar AES-256-GCM ile korunur. Anahtar, ana paroladan PBKDF2-SHA256 (600.000 tur) ile türetilen bir anahtarla sarılır.
- **Ana parola unutulursa şifreler geri getirilemez.** Kurtarma yolu yoktur; yalnızca kasa sıfırlanabilir.
- Kasa, işlem yapılmazsa 5 dakika sonra kilitlenir (Ayarlar'dan değişir).
- Sayfa hiçbir adrese bağlanamaz. Bunu tarayıcı, dosyanın içindeki güvenlik kuralıyla (CSP) uygular.
- Kopyalanan şifre panoda kalır. Windows pano geçmişi (Win+V) açıksa orada da görünür.
- Klasörlerdeki metin dosyalarında duran eski şifreler korunmaz. Bunları Şifreler sekmesine taşıyıp dosyadan silin.
- Ana parolayı değiştirmek eski yedekleri etkilemez; onlar eski parolayla açılır.

## Sınırlar

- Firefox ve Safari desteklenmez. Edge veya Chrome 123 ya da daha yeni olmalıdır.
- Word ve Excel dosyaları sayfada açılmaz. **Yolu kopyala** ile Dosya Gezgini'nden açın. Tam yol için Ayarlar'a ana klasörün yolunu bir kez yazın.
- Aynı ana klasör iki yerde birden açıksa son kayıt diğerini sessizce ezmez; hangi sürümün kalacağı sorulur. Birleştirme yapılmaz, bu yüzden ortak klasörde eşzamanlı çalışma için uygun değildir.

## Geliştirme

```
src/js/core/    veri katmanı: vault, database, repository, workspace, files, recents
src/js/ui/      ekranlar: start, shell, home (Özet), notes, secrets, files, search, settings; logo: çalışma alanı logosu
src/css/        stiller
build/          tek dosyada birleştirme ve CSP özetleri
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
- Şema değişikliği, `src/js/core/database.js` içindeki `MIGRATIONS` dizisinin sonuna yeni adım eklenerek yapılır. Eski veritabanları açılışta kendiliğinden yükseltilir.
- Sürüm numarası `package.json` dosyasından gelir.
