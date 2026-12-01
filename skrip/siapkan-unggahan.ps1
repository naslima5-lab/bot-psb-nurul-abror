# Menyiapkan folder unggahan (bot-psb-hf) dari folder proyek.
# Hanya berkas yang perlu dibagikan; .env, node_modules, sesi-wa tidak ikut.
$ErrorActionPreference = "Stop"

$proyek = Split-Path -Parent $PSScriptRoot
$tujuan = Join-Path (Split-Path -Parent $proyek) "bot-psb-hf"

if (Test-Path $tujuan) { Remove-Item $tujuan -Recurse -Force }
New-Item -ItemType Directory -Path $tujuan | Out-Null

$berkas = @(
  ".dockerignore", ".env.example", ".gitignore", "Dockerfile", "index.js",
  "kampanye.json", "knowledge.md", "kontak-import.csv", "mulai-bot.bat",
  "package.json", "package-lock.json", "PANDUAN-LANGKAH.md", "README.md",
  "render.yaml", "docker-compose.yml", "brosur-umum.jpg", "brosur-biaya.jpg"
)
foreach ($f in $berkas) {
  Copy-Item (Join-Path $proyek $f) (Join-Path $tujuan $f) -Force
}

foreach ($d in @("src", "skrip")) {
  Copy-Item (Join-Path $proyek $d) (Join-Path $tujuan $d) -Recurse -Force
}
New-Item -ItemType Directory -Path (Join-Path $tujuan "assets") | Out-Null
Copy-Item (Join-Path $proyek "assets\logo-nurul-abror-640.png") (Join-Path $tujuan "assets") -Force

New-Item -ItemType Directory -Path (Join-Path $tujuan "data") | Out-Null
Set-Content -Path (Join-Path $tujuan "data\.gitkeep") -Value "" -NoNewline -Encoding ascii

$jumlah = (Get-ChildItem $tujuan -Recurse -File).Count
$ukuran = [math]::Round(((Get-ChildItem $tujuan -Recurse -File | Measure-Object Length -Sum).Sum) / 1MB, 2)
Write-Host "Folder unggahan siap: $tujuan"
Write-Host "  $jumlah berkas, $ukuran MB"
