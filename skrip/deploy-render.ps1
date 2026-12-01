# Membuat (atau memperbarui) layanan web gratis di Render lewat API.
# Pakai:  $env:RENDER_API_KEY="rnd_..."; .\skrip\deploy-render.ps1
$ErrorActionPreference = "Stop"

$token = $env:RENDER_API_KEY
if (-not $token) { throw "RENDER_API_KEY belum diisi." }

$proyek = Split-Path -Parent $PSScriptRoot
$nama = "bot-psb-nurul-abror"
$repo = "https://github.com/naslima5-lab/bot-psb-nurul-abror"

$h = @{
  Authorization = "Bearer $token"
  Accept        = "application/json"
  "User-Agent"  = "bot-psb"
}

function Kirim($metode, $url, $isi) {
  $param = @{ Uri = $url; Method = $metode; Headers = $h; ContentType = "application/json; charset=utf-8" }
  if ($null -ne $isi) { $param.Body = [Text.Encoding]::UTF8.GetBytes(($isi | ConvertTo-Json -Depth 8 -Compress)) }
  try { return Invoke-RestMethod @param }
  catch { throw "Render menolak $metode $url -> $($_.ErrorDetails.Message) $($_.Exception.Message)" }
}

$pemilik = (Invoke-RestMethod -Uri "https://api.render.com/v1/owners?limit=1" -Headers $h)[0].owner
Write-Host "Akun Render: $($pemilik.name) ($($pemilik.email))"

# ---- Kumpulkan rahasia dari .env laptop (tidak ditampilkan) ----
$env_lokal = @{}
foreach ($baris in Get-Content (Join-Path $proyek ".env")) {
  if ($baris -match "^\s*#" -or $baris -notmatch "=") { continue }
  $kunci, $nilai = $baris.Split("=", 2)
  $env_lokal[$kunci.Trim()] = $nilai.Trim()
}

$perlu = @("GROQ_API_KEY", "TELEGRAM_BOT_TOKEN", "ADMIN_CHAT_ID", "HF_TOKEN")
$kosong = $perlu | Where-Object { -not $env_lokal[$_] }
if ($kosong) { throw "Nilai ini kosong di .env: $($kosong -join ', ')" }

$sandi = $env_lokal["SYNC_SECRET"]
if (-not $sandi) {
  $acak = [byte[]]::new(18)
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($acak)
  $sandi = ([BitConverter]::ToString($acak) -replace "-", "").ToLower()
  Add-Content (Join-Path $proyek ".env") "`r`nSYNC_SECRET=$sandi"
  Write-Host "SYNC_SECRET baru dibuat dan disimpan di .env."
}

$daftarEnv = @(
  @{ key = "GROQ_API_KEY"; value = $env_lokal["GROQ_API_KEY"] },
  @{ key = "TELEGRAM_BOT_TOKEN"; value = $env_lokal["TELEGRAM_BOT_TOKEN"] },
  @{ key = "ADMIN_CHAT_ID"; value = $env_lokal["ADMIN_CHAT_ID"] },
  @{ key = "HF_TOKEN"; value = $env_lokal["HF_TOKEN"] },
  @{ key = "HF_BACKUP_REPO"; value = "naslima/bot-psb-backup" },
  @{ key = "SYNC_SECRET"; value = $sandi },
  @{ key = "MODE_SERVER"; value = "primary" },
  @{ key = "WA_GRATIS"; value = "ya" },
  @{ key = "FOLLOWUP_AKTIF"; value = "ya" },
  @{ key = "WA_PAIRING_NUMBER"; value = "628170171071" },
  @{ key = "GROQ_MODEL"; value = ($env_lokal["GROQ_MODEL"], "llama-3.1-8b-instant" | Where-Object { $_ })[0] },
  @{ key = "GROQ_MODEL_CADANGAN"; value = ($env_lokal["GROQ_MODEL_CADANGAN"], "qwen/qwen3.8-27b" | Where-Object { $_ })[0] },
  @{ key = "GROQ_TEMPERATURE"; value = ($env_lokal["GROQ_TEMPERATURE"], "0.75" | Where-Object { $_ })[0] }
)

# ---- Cari layanan yang sudah ada ----
$layanan = $null
$semua = Invoke-RestMethod -Uri "https://api.render.com/v1/services?limit=50" -Headers $h
foreach ($b in $semua) { if ($b.service.name -eq $nama) { $layanan = $b.service; break } }

if ($layanan) {
  Write-Host "Layanan sudah ada: $($layanan.id) - memperbarui pengaturan."
} else {
  $badan = @{
    type    = "web_service"
    name    = $nama
    ownerId = $pemilik.id
    repo    = $repo
    branch  = "main"
    autoDeploy = "yes"
    serviceDetails = @{
      env      = "docker"
      plan     = "free"
      region   = "singapore"
      healthCheckPath = "/health"
      envSpecificDetails = @{
        dockerfilePath = "./Dockerfile"
        dockerContext  = "./"
      }
    }
  }
  $layanan = (Kirim POST "https://api.render.com/v1/services" $badan).service
  Write-Host "Layanan dibuat: $($layanan.id)"
}

# ---- Pasang environment (mengganti seluruh daftar) ----
Kirim PUT "https://api.render.com/v1/services/$($layanan.id)/env-vars" $daftarEnv | Out-Null
Write-Host "$($daftarEnv.Count) environment dipasang (nilai tidak ditampilkan)."

# ---- Deploy ----
$deploy = Kirim POST "https://api.render.com/v1/services/$($layanan.id)/deploys" @{} 
Write-Host "Deploy dimulai: $($deploy.id)"

$alamat = if ($layanan.serviceDetails.url) { $layanan.serviceDetails.url } else { "https://$($layanan.slug).onrender.com" }
Write-Host ""
Write-Host "Alamat layanan: $alamat"
Write-Host "Pantau di: https://dashboard.render.com/web/$($layanan.id)"
$alamat | Set-Content (Join-Path $proyek "data\alamat-render.txt")
