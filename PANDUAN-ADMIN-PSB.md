# 📘 Panduan Admin PSB — Bot WhatsApp Nurul Abror

Panduan untuk **tim admin PSB** dalam mengoperasikan dashboard bot.
Simpan dokumen ini sebagai rujukan bersama. Jangan pernah membagikan file `.env` asli.

---

## 1. Akses & Login

- **Alamat dashboard:** `https://bot-psb-nurul-abror.onrender.com/admin`
- **Halaman QR / status WA:** `https://bot-psb-nurul-abror.onrender.com/`
- **Cara login:** masukkan **Username** + **Password** (tanpa email).

### Akun default (3 admin)

| Username | Nama  |
|----------|-------|
| `abror`  | Abror |
| `bima`   | Bima  |
| `sela`   | Sela  |

- **Password default:** `NurulAbror2026!#`
- Password bisa diganti di menu **Profil** (ganti password) pada dashboard.
- Bila lupa password: hubungi pemilik server untuk reset via env `ADMIN_PANEL_PASS`.

> Setelah login, sesi berlaku 7 hari. Jika "sesi berakhir", refresh halaman (Ctrl+F5) lalu login ulang.

---

## 2. Ringkasan Fitur (tab di dashboard)

1. 👥 **Kontak** — kelola kontak, kategori, pencarian, impor, klasifikasi AI.
2. 💰 **Tagihan & Pengumuman** — buat & kirim tagihan/pengumuman.
3. 📅 **Jadwal Mengajar** — jadwal + auto-reminder ke guru.
4. 📤 **Kirim Terjadwal** — kirim pesan terjadwal (orang/grup/kontak) + status antrian.
5. 👥 **Grup WA** — ambil & pilih grup tujuan.
6. 📥 **Impor CSV** — impor kontak/jadwal massal.
7. 🚨 **Peringatan Bahaya** — pesan darurat cepat.
8. ↩️ **Tarik Pesan** — recall pesan salah + ucapan maaf.

Statistik di atas dashboard: **✅ Pesan Terkirim** dan **⏳ Dalam Antrian** (update otomatis tiap 5 detik).

---

## 3. Kategori Kontak

Kategori yang valid:

- `CALON_SANTRI`
- `WALI_SANTRI`
- `GURU`
- `ALUMNI`
- `DONATUR`

---

## 4. Tab Kontak

### Mencari kontak
- **Berdasarkan nama:** ketik bagian **awal atau akhir** nama.
- **Berdasarkan nomor:** ketik **3+ digit berurutan** apa pun posisinya (awal/tengah/akhir).
  - Contoh: ketik `389` → menemukan `6283890495115`.

### Menambah kontak
- Klik **+ Tambah Kontak**.
- Isi **Channel** (WhatsApp/Telegram) dan **Nomor/ID** (wajib).
- **Nama**, **Kategori**, dan **Keterangan** boleh dikosongkan.
- Klik **Simpan**.

### Edit / Hapus
- **Edit** untuk mengubah data.
- **Hapus** untuk menonaktifkan kontak.

### Kategori massal
- Centang beberapa kontak → pilih kategori pada bar **Terapkan ke Terpilih** → **Terapkan**.
- Gunakan checkbox **pilih semua** di header tabel.

### Klasifikasi AI
- Tombol **Klasifikasi AI** mengelompokkan kontak otomatis per kategori (bertahap).
- Aturan klasifikasi bisa diisi agar AI mengikuti kebijakan tertentu.

### Impor
- **Impor CSV / Teks**, **Impor AI** (dari foto/teks), dan **Impor Google Contacts**.

### Pulihkan kontak terhapus
- Tombol **♻️ Pulihkan Terhapus** mengembalikan kontak yang terlanjur dihapus (dari data antrian).

### Tanda "Tidak Aktif"
- Nomor yang tidak terdaftar di WhatsApp **tidak dihapus**, hanya ditandai **⚠️ Tidak Aktif** (nama oranye).

---

## 5. Tab Peringatan Bahaya (pesan darurat)

1. Pilih **Template** (gempa, maling, dll) atau **Tulis Sendiri** (maks **1500 karakter**).
2. Pilih **Target**:
   - **Kategori** → muncul daftar kontak dengan checkbox + **Centang semua**. Hanya yang dicentang yang dikirim. Kontak ⚠️ ditandai.
   - **Grup** → centang grup.
   - **Orang** → centang kontak.
3. Klik **🚨 KIRIM SEKARANG**.
4. Pesan **masuk antrian** dan dikirim **bertahap** (jeda anti-spam), bukan sekaligus.
5. Notifikasi hasil (sukses/gagal) muncul di **Telegram + WA admin** lengkap dengan **nama + nomor**.

> Catatan: hitungan karakter (0/1500) berubah otomatis saat mengetik.

---

## 6. Tab Kirim Terjadwal

- **+ Buat Pengiriman**: judul, target (kontak/grup/orang), waktu (ISO), ulangan (sekali/harian/mingguan), isi pesan, brosur.
- **📬 Antrian** menampilkan: menunggu • selesai • gagal.
- **🔍 Lihat Daftar Gagal**: menampilkan **nama, nomor, dan alasan** tiap pesan gagal.
- **⛔ Batalkan Belum Terkirim**: membatalkan semua pesan yang belum terkirim.

---

## 7. Tab Tarik Pesan (Recall)

- Menampilkan daftar pesan yang **sudah terkirim** dan bisa ditarik.
- Centang pesan → **↩️ Tarik Semua + Maaf**.
- Pesan ditarik **bertahap** (anti-spam), lalu bot otomatis mengirim ucapan maaf sopan:
  > "🙏 Maaf, pesan sebelumnya salah kirim. Mohon diabaikan ya. Terima kasih atas pengertiannya."

> Hanya berlaku untuk pesan yang dikirim **setelah** fitur ini aktif, dan **wajib WhatsApp tersambung**.

---

## 8. Jadwal Kirim Aman (Anti-Ban)

Bot hanya mengirim pada kondisi aman agar tidak diblokir WhatsApp:

- **Jam:** 07:00–21:00 WIB (di luar jam, antrian menunggu).
- **Jeda:** acak 45–90 detik antar pesan.
- **Batas harian:** maks 80 pesan/hari (reset tiap hari).
- **Istirahat:** 15 menit tiap 15 pesan.

Pengaturan bisa diubah lewat env di Render:

| Env | Default | Arti |
|-----|---------|------|
| `JAM_KIRIM_MULAI` | `7` | Jam mulai (WIB) |
| `JAM_KIRIM_SELESAI` | `21` | Jam berhenti (WIB) |
| `MAKS_KIRIM_HARIAN` | `80` | Batas pesan per hari |
| `JEDA_MIN_MS` | `45000` | Jeda minimum (ms) |
| `JEDA_MAX_MS` | `90000` | Jeda maksimum (ms) |

---

## 9. Notifikasi

- **Telegram admin** (`ADMIN_CHAT_ID`) dan **WhatsApp admin** (`NOTIF_WA_ADMIN`, default `0819619191`).
- Setiap pesan terkirim/gagal memberi notifikasi **nama + nomor**.
- Proses penting (klasifikasi, impor, tarik, dll) juga memberi notifikasi.

---

## 10. Troubleshooting

| Masalah | Penyebab | Solusi |
|--------|----------|--------|
| "WhatsApp belum tersambung" / root "Menunggu QR" | Sesi WA logout | Buka `/` scan QR, atau kirim `/tautkan` ke bot Telegram (kode 8 digit), atau `/qr` untuk gambar QR |
| "data.filter is not a function" saat muat kontak | Sesi dashboard berakhir | Refresh (Ctrl+F5) lalu login ulang |
| Nomor tidak terkirim | Nomor tidak terdaftar WA | Ditandai ⚠️, tidak dihapus; perbaiki nomor / minta kontak simpan nomor |
| Banyak gagal | WA banned sementara | **Berhenti kirim 1–2 hari**, jangan retry terus; setelah lepas kirim sedikit-sedikit |
| Total "Pesan Terkirim" tidak berubah | Belum ada kirim sukses / antrian dibatalkan | Counter kumulatif; bertambah tiap kirim sukses |
| Antrian lama muncul lagi | Cadangan HF lama | Pembatalan kini memperbarui cadangan; klik "Batalkan Belum Terkirim" |

---

## 11. Aturan Pemakaian (WAJIB)

- Jangan kirim pesan massal dalam jumlah besar sekaligus.
- Utamakan kontak yang **menyimpan nomor bot** / sudah opt-in.
- Hormati jadwal aman; jangan menaikkan batas tanpa alasan.
- Jaga kerahasiaan `ADMIN_PANEL_PASS` dan token.
- Laporkan jika nomor diblokir; tunggu pemulihan sebelum kirim lagi.