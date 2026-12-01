# PANDUAN DARI NOL (untuk pemula)

## Bagaimana cara kerjanya?
1. Wali/calon santri mengirim pesan ke bot (Telegram atau WhatsApp).
2. Program kita menerima pesan itu, lalu mengirimkannya ke AI (Groq) bersama isi file `knowledge.md`.
3. AI menjawab berdasarkan data pesantren. Program mengirim jawabannya kembali ke chat.
4. Kalau AI tidak tahu jawabannya, panitia dikabari lewat Telegram.

Jadi yang Anda kerjakan: (a) isi data di `knowledge.md`, (b) siapkan akun-akun, (c) jalankan programnya.

## SARAN: mulai dari TELEGRAM dulu (lebih mudah), WhatsApp belakangan.

---
## TAHAP 1 - Pasang Node.js (sekali saja)
1. Buka https://nodejs.org lalu unduh versi LTS, install seperti aplikasi biasa (Next, Next).
2. Ekstrak file `bot-psb.zip` ke satu folder, misalnya `Documents/bot-psb`.

## TAHAP 2 - Buat API key AI (Groq)
1. Buka https://console.groq.com lalu daftar (bisa dengan akun Google).
2. Menu **API Keys** → **Create API Key**, salin kuncinya (dimulai `gsk_...`). Simpan, jangan dibagikan.
3. Groq punya kuota gratis yang cukup besar, jadi bisa dicoba tanpa mengisi saldo.
4. Model yang dipakai: `openai/gpt-oss-120b` (sudah diatur di `.env`). Model `llama-3.x` **tidak tersedia lagi** di Groq, jadi jangan diganti ke model itu.

## TAHAP 3 - Buat bot Telegram
1. Di Telegram, cari `@BotFather`, kirim `/newbot`.
2. Isi nama bot (mis. "Admin PSB Pesantren X") dan username yang berakhiran `bot` (mis. `psb_pesantrenx_bot`).
3. BotFather memberi TOKEN. Salin.
4. Untuk menerima notifikasi: cari `@userinfobot`, tekan Start, catat angka "Id" Anda. Lalu buka bot Anda sendiri dan tekan Start.

## TAHAP 4 - Isi pengaturan
1. Di folder bot-psb, salin `.env.example` menjadi `.env` (nama persis `.env`).
2. Buka dengan Notepad, isi:
   - GROQ_API_KEY = kunci dari Tahap 2
   - TELEGRAM_BOT_TOKEN = token dari Tahap 3
   - ADMIN_CHAT_ID = **angka** Id Anda (bukan @username). Boleh lebih dari satu, pisahkan koma.
3. Biarkan baris WA_ kosong dulu.

## TAHAP 5 - Jalankan
Cara termudah: **klik dua kali file `mulai-bot.bat`**.

Cara manual:
1. Windows: buka folder bot-psb, klik kolom alamat, ketik `cmd`, Enter.
   Mac: klik kanan folder, "New Terminal at Folder".
2. Ketik `npm install` lalu Enter (tunggu selesai).
3. Ketik `npm run cek` lalu Enter untuk memastikan semua pengaturan benar.
4. Ketik `npm start` lalu Enter. Muncul "Bot Telegram berjalan".
5. Buka bot Anda di Telegram, kirim "assalamu'alaikum, manhajnya apa?" dan lihat jawabannya.
6. Menghentikan: tekan Ctrl+C.

Selama langkah ini berjalan, bot hanya hidup saat komputer menyala. Lanjut Tahap 6 agar hidup 24 jam.

## TAHAP 6 - Agar hidup 24 jam
Pilih salah satu:
- Railway.app atau Render.com (paling mudah, unggah folder/GitHub, isi isi `.env` di menu Variables, perintah start: `npm start`).
- VPS murah (sekitar 50-100 ribu/bulan), lalu jalankan dengan `pm2`.
Kalau Anda mau, saya bantu detailnya sesuai pilihan Anda.

## TAHAP 7 - WhatsApp (setelah Telegram jalan)
1. Buka https://developers.facebook.com, login dengan Facebook, Create App, pilih tipe Business, tambahkan produk WhatsApp.
2. Di menu WhatsApp > API Setup, catat: Phone number ID dan Access token. Isi ke `.env` (WA_TOKEN, WA_PHONE_NUMBER_ID). WA_VERIFY_TOKEN isi kata rahasia bebas.
3. Bot harus sudah online di internet (Tahap 6) dengan alamat https, mis. `https://bot-psb.up.railway.app`.
4. Di Meta: WhatsApp > Configuration > Webhook: Callback URL `https://ALAMAT-ANDA/webhook`, Verify token sama dengan WA_VERIFY_TOKEN, lalu Verify and Save, dan Subscribe ke `messages`.
5. Untuk memakai nomor WA pesantren sendiri, Meta meminta verifikasi bisnis dan nomor yang belum terdaftar di aplikasi WhatsApp biasa. Untuk uji coba, Meta menyediakan nomor tes.

## Cara mengubah jawaban bot
Cukup edit `knowledge.md` dan simpan. Perubahan langsung berlaku, tidak perlu restart.

---
## TAHAP 8 - Follow-up mingguan & broadcast link kegiatan

### Apa yang dilakukan
- **Follow-up otomatis**: kontak yang pernah chat akan dikirimi pesan lembut maksimal 2x seminggu (jarak minimal 3 hari, jam 08.00-20.00 WIB). Isi pesan ditulis AI secara personal, menyambung ke pertanyaan terakhir mereka, dan topiknya berganti-ganti (diatur di `kampanye.json` bagian `topik`).
- **Broadcast terjadwal**: link kegiatan/Instagram dikirim pada tanggal & jam yang Anda tentukan (`kampanye.json` bagian `jadwal`, ubah `"aktif": true`).
- **Berhenti otomatis**: setiap pesan mencantumkan cara berhenti (balas BERHENTI). Kontak yang berhenti tidak dikirimi lagi. Jika 6 pesan beruntun tidak dibalas, pengiriman ke kontak itu dijeda.
- **Catat calon pendaftar**: jika wali menyebut nama calon santri/jenjang, tercatat otomatis dan panitia dikabari di Telegram. Ketik `/laporan` di bot (dari akun admin) untuk ringkasan.

### Cara mengaktifkan
1. Isi `.env`: `FOLLOWUP_AKTIF=ya`.
2. Edit `kampanye.json`: isi link Instagram/kegiatan di `topik` dan `jadwal`.
3. Restart program.

### Penting: WhatsApp & pesan di luar 24 jam
Aturan WhatsApp: bisnis hanya bebas membalas dalam 24 jam setelah pelanggan mengirim pesan. Di luar itu **wajib memakai template yang disetujui Meta** (berbayar per pesan, tarif mengikuti Meta).
1. Buka WhatsApp Manager > Message Templates > Create template.
2. Kategori: Marketing. Bahasa: Indonesian. Nama contoh: `info_psb`.
3. Isi body persis seperti ini (2 variabel):
   `Assalamu'alaikum {{1}}. Kami dari panitia penerimaan santri baru ingin berbagi informasi: {{2}} Balas BERHENTI jika tidak ingin menerima info lagi.`
4. Isi contoh variabel, kirim untuk persetujuan (biasanya menit hingga jam).
5. Setelah disetujui: `.env` isi `WA_TEMPLATE_NAME=info_psb`.

### Menghubungi nomor dari database
Menghubungi nomor yang belum pernah chat dan belum setuju dihubungi melanggar kebijakan WhatsApp (nomor bisa dibatasi/diblokir) dan berisiko dari sisi UU Pelindungan Data Pribadi. Maka sistem hanya mengirim ke nomor di `kontak-import.csv` yang kolom izinnya `ya`.
Cara mendapat izin yang aman:
- Formulir pendaftaran/info dengan kotak centang "Saya bersedia dihubungi panitia via WhatsApp".
- Bagikan link `https://wa.me/628170171071?text=Info%20PSB` di Instagram, grup, brosur, dan QR code. Orang yang klik lalu chat otomatis masuk daftar follow-up.
- Pesan pertama ke database lama: kirim manual satu kali yang meminta izin ("Boleh kami kirimi info PSB?"), lalu catat yang menjawab ya.

---
## Catatan Nurul Abror
- Foto profil bot: pakai `assets/logo-nurul-abror-640.png`. Di Telegram: @BotFather > /setuserpic > pilih bot > kirim gambar. Nama bot saran: "Admin PSB Nurul Abror".
- Link WhatsApp untuk disebar (Instagram, brosur, QR code): https://wa.me/628170171071?text=Assalamu'alaikum%2C%20saya%20ingin%20info%20PSB%20Nurul%20Abror
- Nomor CS resmi satu-satunya: **08170171071** (dipakai di bot, brosur, dan materi publikasi).
- Sebelum WhatsApp resmi (Cloud API) disambungkan, nomor 08170171071 yang dipakai di materi publikasi tidak boleh sedang aktif di aplikasi WhatsApp biasa. Jika ingin tetap memakai nomor itu di HP, gunakan nomor lain khusus untuk bot.

---
## Perintah bot

| Perintah | Untuk siapa | Fungsi |
|---|---|---|
| `/start` | semua | Memulai percakapan |
| `/help` | semua | Panduan singkat |
| `/reset` | semua | Menghapus konteks percakapan |
| `/biaya` | semua | Mengirim gambar pamflet + ringkasan jadwal & total biaya |
| `/id` | semua | Menampilkan ID angka Telegram (untuk `ADMIN_CHAT_ID`) |
| `/laporan` | panitia | Ringkasan kontak & calon pendaftar |
| `/status` | panitia | Status bot, model AI, follow-up |

## Jika ada masalah (troubleshooting)

**1. "node is not recognized" / "npm is not recognized"**
Node.js belum ada di PATH. Paling cepat: pakai `mulai-bot.bat` (sudah otomatis mencari Node).
Atau tambahkan `C:\Program Files\nodejs` ke Environment Variables > Path, lalu **tutup dan buka lagi** Command Prompt.

**2. "npm.ps1 cannot be loaded because running scripts is disabled"**
Buka PowerShell, jalankan sekali:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`
Atau gunakan Command Prompt (`cmd`) / `mulai-bot.bat`, bukan PowerShell.

**3. Balasan bot selalu "Maaf, sedang ada gangguan teknis"**
Berarti model AI gagal dipanggil. Jalankan `npm run cek` — biasanya karena:
- `GROQ_MODEL` diisi model yang tidak tersedia di akun Groq Anda → ganti ke `openai/gpt-oss-120b`.
- `GROQ_API_KEY` salah atau kuota habis.
- Komputer tidak terhubung internet.

Catatan kuota: paket gratis Groq membatasi **8.000 token per menit**. Bot sudah
menyiasatinya — hanya bagian `knowledge.md` yang relevan yang dikirim ke AI, jawaban
dibatasi pendek, permintaan diantre satu per satu, dan bila tetap kena batas bot
mencoba ulang otomatis. Kalau muncul balasan "sedang menerima banyak pertanyaan",
artinya sedang ramai; bot tetap membalas sopan dan menyertakan nomor WhatsApp panitia.
Bila ini sering terjadi, pilihannya: ringkas `knowledge.md`, atau naikkan paket Groq
(Dev Tier berbayar).

**4. Notifikasi panitia tidak masuk**
`ADMIN_CHAT_ID` harus **ID angka**, bukan `@username` bot. Ketik `/id` di bot untuk melihat ID Anda.
Gejala di log: `Forbidden: the bot can't send messages to the bot`.

**5. "409 Conflict" saat start**
Bot ini sudah berjalan di jendela lain. Tutup jendela lama, atau jalankan:
`taskkill /IM node.exe /F` (hati-hati: mematikan semua proses Node).

**6. Bot berhenti saat laptop mati/sleep**
Itu normal. Untuk hidup 24 jam lihat Tahap 6. Bila hanya ingin tetap hidup saat laptop menyala, biarkan `mulai-bot.bat` terbuka.

**7. Cek kesehatan sistem kapan saja**
`npm run cek` — memeriksa Node, file, token Telegram, model AI, dan database.

---

## Tahap 7 — Bot hidup di server gratis (Render), laptop boleh dimatikan

Bot sekarang berjalan di internet, bukan di laptop. Alamatnya:

**https://bot-psb-nurul-abror.onrender.com**

Cek kapan saja di browser: `.../health` — muncul `"waConnected":true` berarti WhatsApp
sudah tersambung. Halaman depan menampilkan QR kalau sesi WhatsApp terputus total.

### Cara kerjanya

1. Kode di laptop dikirim ke GitHub (`naslima5-lab/bot-psb-nurul-abror`) dengan
   `skrip\unggah-github.ps1`.
2. Render mendeteksi kiriman itu, membangun ulang bot, lalu menjalankan `index.js`
   di server.
3. Sebelum WhatsApp dinyalakan, bot mengunduh cadangan dari Hugging Face
   (`naslima/bot-psb-backup`): kontak + sesi WhatsApp. Karena itu **tidak perlu
   memindai QR** setiap server restart — sudah terbukti pulih dalam ±25 detik.
4. Selama hidup, bot menyimpan ulang cadangan tiap 15 menit dan sekali lagi saat
   dimatikan. Server gratis menghapus disk setiap restart, jadi cadangan inilah
   yang menjaga sesi tidak hilang.
5. Render mematikan service setelah 15 menit tanpa kunjungan. Bot mencegahnya
   sendiri dengan memanggil `/health` tiap 10 menit. Kalau toh tertidur, pesan
   WhatsApp yang masuk akan dijawab setelah bot bangun.

### Kalau mengubah kode di laptop

```
.\skrip\siapkan-unggahan.ps1
$env:GITHUB_TOKEN="token_github_anda"
.\skrip\unggah-github.ps1
```

Render otomatis membangun ulang (±2 menit). Belum perlu menyentuh dashboard.

### Kalau ingin memaksa bangun / membangun ulang

Buka https://dashboard.render.com → service `bot-psb-nurul-abror` →
tombol **Manual Deploy → Deploy latest commit**.

### Melihat catatan (log)

Dashboard Render → tab **Logs**. Baris penting:
- `[awan] ... berkas dipulihkan` — sesi WhatsApp diambil dari cadangan.
- `WhatsApp gratis tersambung ✅` — WhatsApp siap.
- `[awan] ... berkas dicadangkan` — cadangan tersimpan.
- `[jaga] memanggil .../health` — penjaga agar tidak tidur.

### Laptop sebagai cadangan (mode siaga)

`.env` di laptop sudah diatur:

```
MODE_SERVER=standby
REMOTE_SYNC_URL=https://bot-psb-nurul-abror.onrender.com
```

Artinya: kalau laptop dinyalakan dan `mulai-bot.bat` dijalankan, bot **tidak**
langsung aktif. Ia hanya memantau server. Bila server tidak menjawab 3 kali
berturut-turut, laptop mengambil alih sehingga WhatsApp tetap dilayani.

**Penting:** jangan menyalakan bot di laptop dalam mode `primary` selama server
Render aktif — dua program tidak boleh memakai satu sesi WhatsApp bersamaan.

Mau kembali sepenuhnya ke laptop? Ubah `.env`: `MODE_SERVER=primary`, kosongkan
`REMOTE_SYNC_URL`, lalu hentikan service di dashboard Render (agar tidak berebut).

### Batas paket gratis Render

- Service tidur setelah 15 menit tanpa kunjungan (sudah dijaga pemicu otomatis).
- Disk dihapus setiap restart — ditutup oleh cadangan Hugging Face.
- Kuota 750 jam/bulan, cukup untuk satu service yang menyala terus.
