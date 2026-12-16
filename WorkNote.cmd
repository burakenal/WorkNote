@echo off
rem WorkNote'u açar. Önce GitHub'daki son sürüme bakar, yenisi varsa indirir. Çift tıklanarak çalışır; yalnızca git gerekir.
rem dist\WorkNote.html derleme çıktısıdır: bu bilgisayarda değişmişse git pull durur ve eski sayfa kalır. Yeni sürüm
rem alınırken bu değişiklik atılır. Başka hiçbir dosyadaki değişikliğe dokunulmaz.
rem "guncelle" ile çağrılırsa sayfayı açmaz: Ayarlar'daki "Yeni sürüme bak" düğmesi böyle çağırır, sayfa kendisi yenilenir.
cd /d "%~dp0"
chcp 65001 >nul
set "SELF=%~f0"
set "ROOT=%~dp0."
setlocal EnableDelayedExpansion
set "GIT_TERMINAL_PROMPT=0"
set "PAGE=dist/WorkNote.html"
set "NOTE="
set "AHEAD=0"
set "BEHIND=0"

rem Düğmenin çalışması için worknote: bağlantısı bu dosyaya bağlanır (yalnızca bu kullanıcıda, yönetici izni istemez).
rem Bağlantıyı başka siteler de çağırabilir; bu yüzden adresin kendisi (%%1) komuta verilmez, tek yapılabilen güncellemedir.
if /i not "%~1"=="guncelle" (
  set "LINK=HKCU\Software\Classes\worknote"
  set "RUN=\"!SELF!\" guncelle"
  reg add "!LINK!" /ve /d "URL:WorkNote" /f >nul 2>nul
  reg add "!LINK!" /v "URL Protocol" /d "" /f >nul 2>nul
  reg add "!LINK!\shell\open\command" /ve /d "!RUN!" /f >nul 2>nul

  rem Sayfanın "Yeni sürüm var" diyebilmesi için Windows yarım saatte bir git fetch çalıştırır. Hiçbir dosya değişmez, yeni
  rem sürüm yalnızca öğrenilir. headless-git pencere açmaz; yeri git sürümüne göre değişir. Yoksa denetim kurulmaz.
  set "GIT="
  for /f "delims=" %%a in ('git --exec-path 2^>nul') do set "GIT=%%a"
  if defined GIT (
    set "GIT=!GIT:/=\!"
    if exist "!GIT!\headless-git.exe" (set "GIT=!GIT!\headless-git.exe") else set "GIT=!GIT!\..\..\bin\headless-git.exe"
    set "JOB=\"!GIT!\" -C \"!ROOT!\" -c credential.interactive=false fetch --quiet"
    if exist "!GIT!" schtasks /create /tn "WorkNote-!USERNAME!" /sc minute /mo 30 /tr "!JOB!" /f >nul 2>nul
  )
)

rem Güncelleme bu dosyayı da değiştirebilir. cmd dosyayı satır satır okur, parantez içini ise baştan belleğe alır;
rem bu yüzden kalan her şey tek parantezin içindedir ve exit ile biter.
(
  echo WorkNote: yeni sürüm denetleniyor...
  git --version >nul 2>nul || set "NOTE=git bulunamadı, yeni sürüm denetlenemedi."
  if not defined NOTE (
    git rev-parse "@{u}" >nul 2>nul || set "NOTE=Bu klasör GitHub'daki bir dala bağlı değil, yeni sürüm denetlenemedi."
  )
  if not defined NOTE (
    git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=15 fetch --quiet || set "NOTE=GitHub'a ulaşılamadı, nedeni yukarıda yazıyor. Eldeki sürümle devam ediliyor."
  )
  if not defined NOTE (
    for /f "tokens=1,2" %%a in ('git rev-list --left-right --count "HEAD...@{u}"') do (
      set "AHEAD=%%a"
      set "BEHIND=%%b"
    )
    if !BEHIND! equ 0 (
      if not exist "dist\WorkNote.html" git checkout --quiet HEAD -- %PAGE%
      git diff --quiet HEAD -- %PAGE% 2>nul && echo WorkNote güncel.|| set "NOTE=%PAGE% bu bilgisayarda değişmiş, GitHub'dakiyle aynı değil. Geri almak için: git checkout HEAD -- %PAGE%"
    ) else if !AHEAD! gtr 0 (
      set "NOTE=Yeni sürüm var ama alınmadı: bu klasörde GitHub'a gönderilmemiş !AHEAD! commit duruyor. Önce git pull ile birleştirin."
    ) else (
      echo Yeni sürüm bulundu:
      git --no-pager log --no-merges "--format=  - %%s" "HEAD..@{u}"
      git merge --ff-only --quiet "@{u}" >nul 2>nul || (
        git checkout --quiet HEAD -- %PAGE%
        git merge --ff-only --quiet "@{u}" || set "NOTE=Yeni sürüm alınamadı. Nedeni yukarıda yazıyor; eldeki sürümle devam ediliyor."
      )
      if not defined NOTE echo WorkNote güncellendi.
    )
  )
  if /i not "%~1"=="guncelle" start "" "dist\WorkNote.html"
  if defined NOTE (
    echo.
    echo !NOTE!
    echo.
    pause
  )
  exit /b
)
