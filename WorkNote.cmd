@echo off
rem WorkNote'u açar. Önce GitHub'daki son sürüme bakar, yenisi varsa indirir. Çift tıklanarak çalışır; yalnızca git gerekir.
rem dist\WorkNote.html derleme çıktısıdır: bu bilgisayarda değişmişse git pull durur ve eski sayfa kalır. Yeni sürüm
rem alınırken bu değişiklik atılır. Başka hiçbir dosyadaki değişikliğe dokunulmaz.
cd /d "%~dp0"
chcp 65001 >nul
setlocal EnableDelayedExpansion
set "GIT_TERMINAL_PROMPT=0"
set "PAGE=dist/WorkNote.html"
set "NOTE="
set "AHEAD=0"
set "BEHIND=0"

rem Güncelleme bu dosyayı da değiştirebilir. cmd dosyayı satır satır okur, parantez içini ise baştan belleğe alır;
rem bu yüzden kalan her şey tek parantezin içindedir ve exit ile biter.
(
  echo WorkNote: yeni sürüm denetleniyor...
  git --version >nul 2>nul || set "NOTE=git bulunamadı, yeni sürüm denetlenemedi."
  if not defined NOTE (
    git rev-parse "@{u}" >nul 2>nul || set "NOTE=Bu klasör GitHub'daki bir dala bağlı değil, yeni sürüm denetlenemedi."
  )
  if not defined NOTE (
    git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=15 fetch --quiet || set "NOTE=GitHub'a ulaşılamadı, nedeni yukarıda yazıyor. Bilgisayardaki sürüm açılıyor."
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
        git merge --ff-only --quiet "@{u}" || set "NOTE=Yeni sürüm alınamadı. Nedeni yukarıda yazıyor; bilgisayardaki sürüm açılıyor."
      )
      if not defined NOTE echo WorkNote güncellendi.
    )
  )
  start "" "dist\WorkNote.html"
  if defined NOTE (
    echo.
    echo !NOTE!
    echo.
    pause
  )
  exit /b
)
