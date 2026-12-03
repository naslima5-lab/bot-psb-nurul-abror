# PANDUAN BROADCAST & PENGIRIMAN OTOMATIS - PANEL ADMIN PSB

**Versi:** 2024-12 | **Bot:** PSB Nurul Abror | **Dashboard:** `/admin`

---

## 📋 DAFTAR ISI

1. [Persiapan Awal](#1-persiapan-awal)
2. [Tab Kontak - Kelola Database](#2-tab-kontak---kelola-database)
3. [Tab Tagihan & Pengumuman](#3-tab-tagihan--pengumuman)
4. [Tab Jadwal Mengajar](#4-tab-jadwal-mengajar)
5. [Tab Kirim Terjadwal](#5-tab-kirim-terjadwal)
6. [Tab Grup WA](#6-tab-grup-wa)
7. [Tab Impor CSV](#7-tab-impor-csv)
8. [Auto-Reminder & Penjadwalan](#8-auto-reminder--penjadwalan)
9. [Keamanan & Batasan](#9-keamanan--batasan)

---

## 1. PERSIAPAN AWAL

### Login Dashboard
1. Buka browser: `https://domain-anda/admin` (atau `http://localhost:3000/admin` di lokal)
2. Masukkan **ADMIN_PANEL_PASS** (default: `NurulAbror2026!#`)
3. Klik **Masuk**

### Variabel Env Wajib
```env
# Dashboard Admin
ADMIN_PANEL_PASS=NurulAbror2026!#    # GANTI INI!

# Follow-up & Broadcast otomatis
FOLLOWUP_AKTIF=ya

# WhatsApp Gratis
WA_GRATIS=ya
WA_PAIRING_NUMBER=628170171071
```

---

## 2. TAB KONTAK - KELOLA DATABASE

### Fitur
- Lihat semua kontak dengan filter (channel, kategori)
- Tambah kontak manual
- Edit kategori & keterangan per kontak

### Kolom Database
| Kolom | Keterangan |
|-------|------------|
| `nama` | Nama wali santri / guru |
| `nomor/ID` | Nomor WA (62...) atau ID Telegram |
| `channel` | `whatsapp` atau `telegram` |
| `kode` | **KATEGORI** (lihat bawah) |
| `keterangan` | Rincian nominal, iuran, info khusus |
| `izin` | `ya` = boleh dikirimi broadcast |
| `berhenti` | `true` = tidak dikirimi |

### Kode Kategori (WAJIB diisi untuk filter broadcast)
| Kode | Target | Contoh Penggunaan |
|------|--------|-------------------|
| `CALON_SANTRI` | Calon santri | Info jadwal tes, daftar ulang |
| `WALI_SANTRI` | Wali santri | **Tagihan, pengumuman, iuran** |
| `GURU` | Guru/ustadz | **Jadwal mengajar, reminder** |
| `ALUMNI` | Alumni | Undangan reunion, donasi |
| `DONATUR` | Donatur | Laporan dana, undangan |

---

## 3. TAB TAGIHAN & PENGUMUMAN

### Tujuan
Kirim rincian iuran/pengumuman **personal per wali santri** menggunakan variabel:
- `{nama}` → nama wali santri dari database
- `{keterangan}` → rincian nominal/iuran dari kolom `keterangan` kontak

### Cara Buat Tagihan Baru
1. Klik **+ Buat Tagihan/Pengumuman**
2. Isi form:
   - **Judul**: Contoh: "Iuran SPP Januari 2025"
   - **Target Kode**: `WALI_SANTRI` (default)
   - **Isi Pesan**: Gunakan variabel `{nama}` dan `{keterangan}`
   - **Keterangan Default**: Fallback jika kontak tidak punya keterangan
   - **Jadwal Otomatis**: `harian` / `mingguan` / `bulanan` / `manual`
   - **Aktif**: Centang untuk otomatis

### Contoh Template Pesan
```
Assalamu'alaikum {nama},

Berikut rincian iuran bulan ini:
{keterangan}

Total: Rp 550.000
Jatuh tempo: 10 setiap bulan
Rekening: BRI 1234-5678-9012 a.n. Yayasan Nurul Abror

Balas BERHENTI jika tidak ingin menerima info ini.
```

### Kirim Manual (Sekali Klik)
1. Pilih tagihan di daftar
2. Klik **Kirim Sekarang**
3. Sistem akan kirim ke semua kontak `WALI_SANTRI` yang `izin=ya`
4. **Delay otomatis**: 25-55 detik per pesan, istirahat 12 menit per 15 pesan, max 100/hari

---

## 4. TAB JADWAL MENGAJAR

### Tujuan
Kelola jadwal mengajar guru + **Auto-Reminder otomatis**:
- ⏰ **30 menit sebelum** jam mengajar → kirim WA/Telegram ke guru
- 📋 **06:30 WIB** → kirim rekap jadwal harian ke semua guru

### Format Data
| Kolom | Contoh | Wajib |
|-------|--------|-------|
| Hari | `Senin` / `Selasa` / `Rabu` dst | ✅ |
| Jam | `07:30` (format 24 jam) | ✅ |
| Mata Pelajaran/Kitab | `Tahfidz 1 Juz` / `Kitab Kuning - Jurumiyah` | ✅ |
| Kelas | `Kelas 1A` / `Kelas 2B` | - |
| Nama Guru | `Ustadz Ahmad` | ✅ |
| Nomor WA | `628123456789` (untuk reminder) | ✅ |
| Aktif | `ya` / `tidak` | ✅ |

### Cara Input
**Opsi A: Manual**
1. Klik **+ Tambah Jadwal**
2. Isi form, klik Simpan

**Opsi B: Impor CSV (Disarankan)**
1. Buka tab **Impor CSV**
2. Paste format:
```csv
hari,jam,mataPelajaran,kelas,namaGuru,nomorWA,aktif
Senin,07:30,Tahfidz 1 Juz,Kelas 1A,Ustadz Ahmad,628123456789,ya
Selasa,08:00,Kitab Kuning,Kelas 2A,Ustadzah Fatimah,628123456788,ya
```
3. Klik **Impor Jadwal dari Teks**

### Contoh Pesan Reminder (Otomatis)
```
⏰ *Pengingat Jadwal Mengajar*

Hari: Senin
Jam: 07:30
Mata Pelajaran/Kitab: Tahfidz 1 Juz
Kelas: Kelas 1A
Guru: Ustadz Ahmad

Sisa waktu: 30 menit lagi. Silakan persiapkan diri. 🤲
```

### Contoh Rekap Pagi 06:30 (Otomatis)
```
📋 *Rekap Jadwal Mengajar Hari Ini (Senin)*

1. 07:30 | Tahfidz 1 Juz | Kelas 1A | Ustadz Ahmad
2. 08:30 | Kitab Kuning - Jurumiyah | Kelas 2A | Ustadzah Fatimah
3. 10:00 | Bahasa Arab - Nahwu | Kelas 1B | Ustadz Khalid

Semoga hari mengajarnya lancar dan berkah! 🤲
```

---

## 5. TAB KIRIM TERJADWAL

### Tujuan
Broadcast terjadwal ke **kontak** atau **grup WA** dengan fitur keamanan penuh.

### Fitur Keamanan (WAJIB)
| Fitur | Nilai | Tujuan |
|-------|-------|--------|
| **Simulasi mengetik** | 2-5 detik | Tampil "mengetik..." di WA |
| **Jeda antar kirim** | 25-55 detik (acak) | Hindari deteksi spam |
| **Istirahat per 15 pesan** | 12 menit | Aman untuk nomor utama |
| **Batas harian** | 100 pesan | Perlindungan nomor 08170171071 |

### Cara Buat Pengiriman
1. Klik **+ Buat Pengiriman**
2. Isi:
   - **Judul**: Contoh: "Broadcast Buka Puasa Bersama"
   - **Target**: `kontak` (pilih kode kategori) atau `grup` (pilih grup)
   - **Kode Target** (jika kontak): `WALI_SANTRI` / `GURU` / `ALUMNI` dst
   - **Waktu**: `2025-03-15T18:30:00+07:00` (format ISO)
   - **Isi Pesan**: Bisa pakai `{nama}`
   - **Brosur Lampiran**: `umum` / `biaya` / `tidak`
   - **Keterangan Brosur**: Caption untuk gambar
   - **Aktif**: Centang

### Variasi Salam Otomatis
Sistem otomatis menambah salam pembuka & penutup acak:
**Pembuka:** `Assalamu'alaikum` / `Assalamu'alaikum warahmatullahi wabarakatuh` / `Selamat pagi` / `Selamat siang`
**Penutup:** `Wassalamu'alaikum` / `Terima kasih` / `Jazakumullah khairan` / `Semoga bermanfaat`

### Contoh Hasil Pesan
```
Assalamu'alaikum Bapak Budi,

Berikut informasi kegiatan Buka Puasa Bersama:
Tanggal: 15 Ramadhan 1446 H
Jam: 17:30 WIB
Tempat: Aula Pesantren

Jazakumullah khairan
```

---

## 6. TAB GRUP WA

### Tujuan
Ambil daftar grup WhatsApp yang diikuti bot, untuk dikirimi broadcast.

### Cara Pakai
1. Pastikan WhatsApp sudah tersambung (scan QR di halaman utama `/`)
2. Klik **🔄 Ambil Daftar Grup**
3. Sistem panggil `sock.groupFetchAllParticipating()`
4. Daftar grup muncul dengan: Nama, ID, Jumlah Anggota
4. Gunakan ID grup di **Tab Kirim Terjadwal** → Target: `grup`

### Catatan
- Hanya grup yang **bot sudah join** yang muncul
- Bot harus menjadi **admin** grup untuk kirim pesan ke grup
- ID grup format: `628170171071-123456@g.us`

---

## 7. TAB IMPOR CSV

### Impor Kontak
**Format:**
```csv
nomor,nama,izin,kode,keterangan
628123456789,Budi Santoso,ya,WALI_SANTRI,Iuran SPP Januari Rp 550.000
628123456788,Siti Rahma,ya,CALON_SANTRI,
628123456787,Ustadz Ahmad,ya,GURU,Nomor WA untuk reminder jadwal
```

**Syarat:**
- `izin` HARUS `ya` (persetujuan wajib)
- `nomor` format `62...` (otomatis konversi dari `08...`)
- `kode` harus salah satu dari 5 kategori valid

### Impor Jadwal
**Format:**
```csv
hari,jam,mataPelajaran,kelas,namaGuru,nomorWA,aktif
Senin,07:30,Tahfidz 1 Juz,Kelas 1A,Ustadz Ahmad,628123456789,ya
Selasa,08:00,Kitab Kuning - Jurumiyah,Kelas 2A,Ustadzah Fatimah,628123456788,ya
```

**File Contoh:** `jadwal-import.csv` (sudah disediakan di repo)

---

## 8. AUTO-REMINDER & PENADAWALAN

### Sistem Otomatis (Jalan di Background)
Jika `FOLLOWUP_AKTIF=ya`, sistem jalan tiap 30 menit (jam 08:00-20:00 WIB):

| Waktu | Aksi |
|-------|------|
| **Tiap menit** | Cek reminder jadwal 30 menit sebelum |
| **06:30 WIB** | Kirim rekap jadwal harian ke semua guru |
| **Sesuai jadwal tagihan** | Kirim tagihan otomatis (harian/mingguan/bulanan) |
| **Sesuai waktu kirim terjadwal** | Eksekusi broadcast terjadwal |

### Log Monitoring
Cek log console untuk monitoring:
```
[reminder] Dikirim ke guru Ustadz Ahmad untuk jadwal Tahfidz 1 Juz
[tagihan] "Iuran SPP Januari" terkirim ke 45 wali santri
[kirim-terjadwal] "Broadcast Buka Puasa" terkirim ke 30 target
[jadwal-rekap] Rekap pagi jadwal mengajar terkirim ke 12 guru
```

---

## 9. KEAMANAN & BATASAN

### Batasan Harian (Hard Limit)
| Jenis | Batas | Alasan |
|-------|-------|--------|
| Pesan ke kontak | 100/hari | Lindungi nomor utama 08170171071 |
| Pesan ke grup | 100/hari | Sama |
| Delay antar pesan | 25-55 detik | Anti-spam WhatsApp |
| Istirahat per 15 pesan | 12 menit | Simulasi manusia |

### Best Practices
1. **Ganti ADMIN_PANEL_PASS** default setelah setup pertama
2. **Jangan kirim ke nomor tanpa izin** (kolom `izin=ya` wajib)
3. **Test dulu** dengan 1-2 nomor sendiri sebelum broadcast massal
4. **Monitor log** saat broadcast pertama kali jalan
5. **Backup kontak** berkala via `/sync/export`

### Troubleshooting
| Masalah | Solusi |
|---------|--------|
| Pesan tidak terkirim | Cek `FOLLOWUP_AKTIF=ya`, cek log error |
| Reminder guru tidak jalan | Pastikan `nomorWA` diisi di jadwal, guru ada di kontak kode `GURU` |
| Broadcast berhenti di tengah | Cek batas 100/hari, tunggu besok |
| Grup tidak muncul | Pastikan bot join grup & jadi admin, WhatsApp tersambung |

---

## 📞 KONTAK BANTUAN

- **Nomor CS Resmi:** 08170171071
- **GitHub Repo:** https://github.com/naslima5-lab/bot-psb-nurul-abror
- **File Panduan Lengkap:** `PANDUAN-LANGKAH.md`

---

*Dokumen ini dibuat untuk memudahkan panitia PSB Nurul Abror menggunakan fitur broadcast & pengiriman otomatis di dashboard `/admin`. Simpan aman, jangan dibagikan ke luar.*