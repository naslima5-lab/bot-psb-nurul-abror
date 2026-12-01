# Mengirim folder unggahan (..\bot-psb-hf) ke GitHub memakai git.
# Pakai:  $env:GITHUB_TOKEN="ghp_..."; .\skrip\unggah-github.ps1
# Catatan: ErrorActionPreference sengaja Continue — git menulis peringatan ke stderr,
# dan di Windows PowerShell itu dianggap error bila mode Stop.
$ErrorActionPreference = "Continue"

$token = $env:GITHUB_TOKEN
if (-not $token) { throw "GITHUB_TOKEN belum diisi." }
$repo = if ($env:GITHUB_REPO) { $env:GITHUB_REPO } else { "bot-psb-nurul-abror" }

$git = "C:\Program Files\Git\cmd\git.exe"
if (-not (Test-Path $git)) { throw "git tidak ditemukan di $git" }
$folder = Join-Path (Split-Path -Parent $PSScriptRoot) "..\bot-psb-hf"
$folder = (Resolve-Path $folder).Path

$h = @{ Authorization = "Bearer $token"; Accept = "application/vnd.github+json"; "User-Agent" = "bot-psb" }
$pemilik = (Invoke-RestMethod -Uri "https://api.github.com/user" -Headers $h).login
Write-Host "Akun GitHub: $pemilik"

# 1) Pastikan repo ada.
try {
  Invoke-RestMethod -Uri "https://api.github.com/user/repos" -Method POST -Headers $h -ContentType "application/json" `
    -Body (@{ name = $repo; private = $false; description = "Bot PSB Pondok Pesantren Nurul Abror (Telegram + WhatsApp + AI)" } | ConvertTo-Json) | Out-Null
  Write-Host "Repo dibuat: $pemilik/$repo"
} catch {
  if ($_.ErrorDetails.Message -match "already exists") { Write-Host "Repo sudah ada, menimpa isinya." }
  else { throw }
}

# 2) Commit lokal di folder unggahan.
$env:GIT_TERMINAL_PROMPT = "0"
function Git { param([string[]]$a) & $git -C $folder @a 2>&1 | Where-Object { $_ -notmatch "^warning:" } | Out-Null; if ($LASTEXITCODE -ne 0) { throw "git gagal: $($a -join ' ')" } }

if (-not (Test-Path (Join-Path $folder ".git"))) { Git @("init", "-b", "main") | Out-Null }
Git @("add", "-A") | Out-Null
& $git -C $folder -c user.name="bot-psb" -c user.email="bot-psb@users.noreply.github.com" commit -m "Bot PSB Nurul Abror $(Get-Date -Format 'yyyy-MM-dd HH:mm')" | Out-Null
$isi = (& $git -C $folder ls-files | Measure-Object).Count
Write-Host "$isi berkas dicommit."

# 3) Kirim ke GitHub (token dikirim lewat header, tidak masuk URL).
& $git -C $folder remote remove origin 2>$null
Git @("remote", "add", "origin", "https://github.com/$pemilik/$repo.git") | Out-Null
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("x-access-token:$token"))
& $git -C $folder -c http.extraheader="AUTHORIZATION: basic $b64" push --force origin HEAD:main
if ($LASTEXITCODE -ne 0) { throw "push ke GitHub gagal (exit $LASTEXITCODE)" }

Write-Host ""
Write-Host "SELESAI. Repo: https://github.com/$pemilik/$repo"
