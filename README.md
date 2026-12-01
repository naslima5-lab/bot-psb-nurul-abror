# Bot PSB Pondok Pesantren Nurul Abror

Layanan penerimaan santri baru (Telegram + WhatsApp gratis + AI) untuk Pondok Pesantren
Nurul Abror, Pamarayan, Serang, Banten. Nomor resmi: **08170171071**.

## Isi layanan

- Menjawab pertanyaan wali santri lewat Telegram dan WhatsApp (gratis, lewat WhatsApp Web).
- Data jawaban diambil dari `knowledge.md` (boleh diedit kapan saja tanpa restart).
- Follow-up mingguan yang halus, maksimal 1 pesan per kontak per minggu.
- Halaman QR di `/` untuk menautkan WhatsApp dari server.

## Menjalankan di server gratis (Render)

1. Repo kode sudah disiapkan di GitHub (`bot-psb-nurul-abror`, publik, tanpa rahasia).
2. Di Render: **New → Web Service**, pilih repo itu. Render membaca `render.yaml`,
   mendeteksi `Dockerfile`, dan memakai paket gratis (region Singapura).
3. Isi **Environment** (Render → service → Environment):

   | Nama | Jenis | Nilai |
   |---|---|---|
   | `GROQ_API_KEY` | secret | kunci Groq (jangan dibagikan) |
   | `TELEGRAM_BOT_TOKEN` | secret | token BotFather |
   | `ADMIN_CHAT_ID` | secret | ID Telegram panitia |
   | `SYNC_SECRET` | secret | kata sandi sinkronisasi (bebas, acak) |
   | `HF_TOKEN` | secret | token Hugging Face untuk cadangan awan |
   | `HF_BACKUP_REPO` | variable | `naslima/bot-psb-backup` |
   | `MODE_SERVER` | variable | `primary` |
   | `WA_GRATIS` | variable | `ya` |
   | `FOLLOWUP_AKTIF` | variable | `ya` |
   | `WA_PAIRING_NUMBER` | variable | `628170171071` |
   | `GROQ_MODEL` | variable | `llama-3.1-8b-instant` |
   | `GROQ_MODEL_CADANGAN` | variable | `qwen/qwen3.8-27b` |
   | `GROQ_TEMPERATURE` | variable | `0.75` |

   `.env` tidak ikut terunggah, jadi rahasia cukup diisi di Render.
4. Deploy pertama: buka `https://<nama-service>.onrender.com/` → tampil QR →
   pindai dengan WhatsApp 08170171071 (**Perangkat Tertaut → Tautkan Perangkat**).
   Bisa juga tanpa memindai: kirim sesi dari laptop dengan
   `node --env-file=.env skrip/dorong-cadangan.mjs https://<nama-service>.onrender.com`.
5. **Agar tidak tidur:** Render gratis mematikan service setelah 15 menit tanpa
   kunjungan HTTP. Bot sudah menjaga dirinya sendiri: `index.js` memanggil
   `RENDER_EXTERNAL_URL/health` tiap 10 menit (variabel ini diisi Render otomatis),
   jadi tidak perlu alat tambahan. Kalau ingin lapis kedua, buat monitor gratis di
   cron-job.org atau UptimeRobot yang memanggil
   `https://<nama-service>.onrender.com/health` tiap 5 menit. Bila bot sempat
   tidur, ia bangun sendiri pada panggilan berikutnya: sesi WhatsApp dipulihkan
   dari cadangan awan (sekitar 1 menit), bukan QR baru.

### Cadangan awan (sesi WhatsApp aman saat restart)

Disk Render gratis bersifat sementara. Karena itu bot otomatis:

- memulihkan `data/` + `sesi-wa/` dari repo dataset privat `naslima/bot-psb-backup`
  setiap kali server menyala (jadi tidak perlu memindai QR ulang), dan
- mencadangkan ulang ke repo itu tiap 15 menit serta saat server dimatikan.

Syaratnya: `HF_TOKEN` dan `HF_BACKUP_REPO` terisi (lihat tabel di atas).

## Menjalankan di Hugging Face Spaces

Hugging Face sekarang mewajibkan langganan **PRO** untuk Space Docker (paket gratis
hanya memberi kuota `cpu-basic = 0`). Bila nanti berlangganan PRO, berkas `Dockerfile`
dan `README.md` sudah siap: buat Space SDK Docker, unggah isi proyek, isi secrets
yang sama, lalu `app_port: 7860`.

## Mode siaga di laptop (cadangan dua arah)

Isi `.env` di laptop:

```
MODE_SERVER=standby
REMOTE_SYNC_URL=https://<nama-service>.onrender.com
SYNC_SECRET=<sama dengan di Render>
```

Perilaku:

- Laptop **tidak** menyalakan WhatsApp/Telegram selama server utama sehat.
- Tiap 3 menit laptop memeriksa `/health`; tiap ±9 menit menarik cadangan
  (`/sync/export`: kontak, jadwal, sesi WhatsApp) ke disk.
- Bila server utama gagal 3 kali berturut-turut, laptop menyalakan bot dari
  cadangan terakhir dan mengirim notifikasi ke admin.
- Begitu server utama sehat lagi, laptop mengirim data terbaru (`/sync/import`)
  lalu mematikan bot lokalnya, supaya tidak ada pesan ganda.

Bila `REMOTE_SYNC_URL` masih kosong, bot tetap berjalan penuh di laptop
(mode darurat), jadi tidak ada layanan yang mati.

## Titik akhir (endpoint)

| Metode | Jalur | Keterangan |
|---|---|---|
| GET | `/` | halaman QR / status tersambung |
| GET | `/qr.png` | QR mentah (PNG) |
| GET | `/health` | `{"status":"ok","waConnected":true}` |
| GET | `/sync/export` | cadangan (butuh header `x-sync-secret`) |
| POST | `/sync/import` | memulihkan cadangan (butuh header `x-sync-secret`) |

Kunci `x-sync-secret` memakai `SYNC_SECRET`; bila kosong dipakai `TELEGRAM_BOT_TOKEN`.

## Menjalankan di laptop (mode penuh)

```
npm install
npm start
```

Panduan langkah demi langkah ada di `PANDUAN-LANGKAH.md`.

## Berkas penting

- `knowledge.md` — seluruh data jawaban panitia.
- `kampanye.json` — 4 tema follow-up mingguan + broadcast terjadwal.
- `brosur-umum.jpg`, `brosur-biaya.jpg` — brosur yang dikirim saat ditanyakan.
- `src/ai.js` — aturan bicara, pemilihan data, dan panggilan Groq.
- `src/brosur.js` — satu sumber kebenaran untuk kedua brosur.
- `src/simpan-awan.js` — pencadangan + pemulihan otomatis ke Hugging Face.
- `render.yaml` — pengaturan deploy gratis di Render.
