@echo off
REM ============================================================
REM  Menjalankan Bot PSB Pondok Pesantren Nurul Abror
REM  Klik dua kali file ini. Jendela jangan ditutup selama
REM  bot diharapkan aktif.
REM ============================================================
chcp 65001 >nul
title Bot PSB - Nurul Abror
cd /d "%~dp0"

REM Pastikan Node.js ditemukan walaupun PATH belum diperbarui
where node >nul 2>nul
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\node.exe" (
    set "PATH=C:\Program Files\nodejs;%PATH%"
  ) else (
    echo.
    echo [GAGAL] Node.js tidak ditemukan.
    echo Install dulu dari https://nodejs.org ^(versi LTS^), lalu jalankan lagi.
    echo.
    pause
    exit /b 1
  )
)

if not exist ".env" (
  echo.
  echo [GAGAL] File .env tidak ada. Salin .env.example menjadi .env lalu isi.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Memasang paket yang dibutuhkan, mohon tunggu...
  call npm install
)

echo.
echo Menjalankan bot... Tekan Ctrl+C untuk menghentikan.
echo.
node --env-file=.env index.js

echo.
echo Bot berhenti. Pesan error di atas bisa disalin ke teknisi.
pause
