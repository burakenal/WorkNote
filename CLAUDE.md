# WorkNote

## Tarayıcı kontrolleri: yalnızca uygulama içi panelde

Bu bilgisayarda ayrı (görünmez) Edge/Chrome açan testler mavi ekranı tetikliyor gibi görünüyor. 15.12.2026'daki 7 çökmenin hepsinde `tests/e2e.mjs` çalışıyordu; çöken parça kurumsal Digital Guardian sürücüsü (`dgmaster.sys`).

- `npm test`, `node tests/e2e.mjs` ve `tests/browser.mjs` kullanan betikleri **çalıştırma**. Playwright, Puppeteer ya da `--headless` ile başka bir tarayıcı da başlatma.
- Arayüzü Claude uygulamasının içindeki tarayıcı panelinde kontrol et: `npm run build`, ardından `preview_start` ile `worknote` (`.claude/launch.json`). `npm run build` tarayıcı açmaz, güvenlidir.
- Panelde klasör seçici yoktur; `tests/serve.mjs` onun yerine tarayıcı içindeki (OPFS) "Örnek Projeler" klasörünü verir. Gerçek klasör seçme ve izin penceresi panelde denenemez. Örnek alan panelde kalıcıdır; ana parolası `tests/e2e.mjs` içindeki `MASTER` değeridir.
- İş bitince sunucuyu `preview_stop` ile kapat; 4178 portunu diğer oturumlar da kullanır.
- `tests/e2e.mjs` dosyasını yeni davranışlara göre güncel tut, ama çalıştırılmadığını teslimde açıkça söyle.
- Kullanıcı testin çalıştırılmasını açıkça isterse önce çökme riskini hatırlat ve açık işlerini kaydetmesini iste.

BT, Digital Guardian'ı güncelleyip sorunun çözüldüğünü doğrulayınca bu bölüm kaldırılabilir.
