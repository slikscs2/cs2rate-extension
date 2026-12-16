@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title CS2RATE - Установка

set "STC_SOURCE=%~dp0CS2RATE"
if not exist "%STC_SOURCE%\manifest.json" set "STC_SOURCE=%~dp0Steam-Trade-Check"
set "STC_INSTALL_DIR=%LOCALAPPDATA%\SteamTradeCheck\Extension"
if not defined LOCALAPPDATA goto :no_local_data

if not exist "%STC_SOURCE%\manifest.json" goto :missing_files
if not exist "%STC_SOURCE%\background.js" goto :missing_files
if not exist "%STC_SOURCE%\steam-panel.js" goto :missing_files

echo Копируем файлы CS2RATE...
"%SystemRoot%\System32\robocopy.exe" "%STC_SOURCE%" "%STC_INSTALL_DIR%" /E /XJ /R:2 /W:1 /NFL /NDL /NJH /NJS /NP /XD _metadata
if errorlevel 8 goto :copy_failed
if not exist "%STC_INSTALL_DIR%\manifest.json" goto :copy_failed

echo.
echo Папка расширения:
echo "%STC_INSTALL_DIR%"
if /i "%~1"=="--prepare-only" exit /b 0

"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "Set-Clipboard -Value $env:STC_INSTALL_DIR -ErrorAction Stop" >nul 2>nul
if errorlevel 1 (
    echo Скопируйте путь из строки выше.
) else (
    echo Путь скопирован в буфер обмена.
)

set "STC_CHROME="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "STC_CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined STC_CHROME if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "STC_CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined STC_CHROME if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set "STC_CHROME=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
if not defined STC_CHROME for /f "delims=" %%I in ('where.exe chrome.exe 2^>nul') do if not defined STC_CHROME set "STC_CHROME=%%I"
if defined STC_CHROME (
    start "" "%STC_CHROME%" "chrome://extensions/"
) else (
    echo Откройте chrome://extensions/ вручную.
)

echo.
echo Первая установка:
echo   1. Включите «Режим разработчика» в Chrome.
echo   2. Нажмите «Загрузить распакованное расширение».
echo   3. Вставьте путь к папке и подтвердите выбор.
echo Если расширение уже загружено из этой папки, нажмите «Перезагрузить» на его карточке.
echo.
pause
exit /b 0

:missing_files
echo Сначала распакуйте весь архив. Папка CS2RATE должна быть рядом с этим BAT-файлом.
goto :failed

:no_local_data
echo Не удалось определить папку LocalAppData текущего пользователя Windows.
goto :failed

:copy_failed
echo Не удалось скопировать файлы расширения.
echo Проверьте доступ к папке "%STC_INSTALL_DIR%" и повторите запуск.

:failed
if /i not "%~1"=="--prepare-only" pause
exit /b 1
