// Jeda pintar per-chat.
//
// Saat panitia (admin manusia) ikut membalas seorang wali santri, bot berhenti
// menjawab DULU untuk chat itu saja — chat wali lain dan chat baru tetap normal.
// Lama jedanya dibaca dari kalimat admin sendiri, lalu bot aktif lagi otomatis.
import { simpanCatatanAdmin } from "./ai.js";

const MS_DETIK = 1000;
const MS_MENIT = 60 * 1000;
const MS_JAM = 60 * 60 * 1000;

const JEDA_NORMAL = 3 * MS_MENIT; // balasan admin biasa
const JEDA_SEBENTAR = 1 * MS_MENIT; // "mohon sebentar ya"
const JEDA_PENUTUP = 60 * MS_MENIT; // salam penutup percakapan
const MAKS_JEDA = 12 * MS_JAM; // pengaman: angka keliru tidak mematikan bot selamanya

// 1) Frasa siaga langsung: bot boleh menjawab lagi saat itu juga.
const FRASA_SIAGA = [
  "silakan dilanjut",
  "ada lagi yang bisa dibantu",
  "ada lagi yg bisa dibantu",
  "silakan ditanyakan lagi",
];

// 4) Frasa penutup percakapan: bot menunggu 1 jam agar tidak menyela salam.
const FRASA_PENUTUP = [
  "saya akhiri dulu",
  "kita akhiri dulu",
  "terima kasih sudah menghubungi",
  "terima kasih telah menghubungi",
  "sama sama bapak",
  "sama sama ibu",
  "selamat beristirahat",
];

// key `${channel}:${userId}` -> waktu (ms) bot boleh aktif lagi
const jeda = new Map();

// Menyeragamkan teks: huruf kecil, tanda baca dibuang, spasi dirapikan.
function normal(teks) {
  return ` ${String(teks ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
}

function punya(teksNormal, frasa) {
  return teksNormal.includes(normal(frasa));
}

// Angka + satuan waktu yang tertulis jelas di kalimat admin.
const SATUAN = { detik: MS_DETIK, menit: MS_MENIT, jam: MS_JAM };

function durasiAngka(t) {
  // Ungkapan khas lebih dulu, karena tidak selalu memakai angka.
  if (/\bsetengah jam\b/.test(t)) return 30 * MS_MENIT;
  if (/\bseperempat jam\b/.test(t)) return 15 * MS_MENIT;
  if (/\bsetengah menit\b/.test(t)) return 30 * MS_DETIK;
  if (/\bsejam\b/.test(t)) return MS_JAM;
  if (/\bsemenit\b/.test(t)) return MS_MENIT;
  if (/\bsedetik\b/.test(t)) return MS_DETIK;

  // Angka digit: "30 detik", "2 menit", "5 menit", "1 jam", "1,5 jam".
  const digit = t.match(/(\d+(?:[.,]\d+)?)\s*(detik|menit|jam)\b/);
  if (digit) {
    const nilai = Number(digit[1].replace(",", "."));
    if (Number.isFinite(nilai) && nilai > 0) return nilai * SATUAN[digit[2]];
  }

  // Angka kata: "lima menit", "dua jam", "sepuluh detik".
  const kata = t.match(
    /\b(se|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|dua belas)\s+(detik|menit|jam)\b/
  );
  if (kata) {
    const nilai = {
      se: 1, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6,
      tujuh: 7, delapan: 8, sembilan: 9, sepuluh: 10, sebelas: 11, "dua belas": 12,
    }[kata[1]];
    if (nilai) return nilai * SATUAN[kata[2]];
  }

  // "setengah" tanpa satuan: anggap setengah menit.
  if (/\bsetengah\b/.test(t)) return 30 * MS_DETIK;

  return null;
}

// Membaca kalimat admin dan menghasilkan lama jeda dalam milidetik.
// 0 artinya bot langsung aktif kembali untuk chat itu.
export function deteksiWaktuAdmin(teksAdmin) {
  const t = normal(teksAdmin);
  if (!t.trim()) return JEDA_NORMAL;

  // 1) Siaga langsung.
  if (FRASA_SIAGA.some((f) => punya(t, f))) return 0;

  // 2) Angka waktu eksplisit.
  const angka = durasiAngka(t);
  if (angka !== null) return Math.min(angka, MAKS_JEDA);

  // 3) "Sebentar" tanpa angka.
  if (/\bsebentar\b/.test(t)) return JEDA_SEBENTAR;

  // 4) Salam penutup percakapan.
  if (FRASA_PENUTUP.some((f) => punya(t, f))) return JEDA_PENUTUP;

  // 5) Balasan admin biasa.
  return JEDA_NORMAL;
}

// Menyalakan jeda untuk satu chat saja, dan menyimpan catatan balasan admin
// ke riwayat chat agar bot tetap nyambung setelah jeda habis.
export function aktifkanJedaAdmin(channel, userId, teksAdmin) {
  if (channel == null || userId == null) return 0;
  const teks = String(teksAdmin ?? "").trim();
  const key = `${channel}:${userId}`;
  const lama = teks ? deteksiWaktuAdmin(teks) : 0;

  if (lama <= 0) jeda.delete(key);
  else jeda.set(key, Date.now() + lama);

  if (teks) {
    try {
      simpanCatatanAdmin(channel, userId, teks);
    } catch (e) {
      console.warn("[jeda] catatan admin tidak tersimpan:", e.message);
    }
  }
  return lama; // 0 = bot langsung aktif
}

// Apakah chat ini sedang dalam masa jeda?
export function sedangDijeda(channel, userId) {
  if (channel == null || userId == null) return false;
  const key = `${channel}:${userId}`;
  const sampai = jeda.get(key);
  if (!sampai) return false;
  if (Date.now() >= sampai) {
    jeda.delete(key);
    return false;
  }
  return true;
}

// Sisa waktu jeda dalam detik (dipakai untuk log/cek manual).
export function sisaJeda(channel, userId) {
  const key = `${channel}:${userId}`;
  const sampai = jeda.get(key);
  if (!sampai) return 0;
  const sisa = sampai - Date.now();
  if (sisa <= 0) {
    jeda.delete(key);
    return 0;
  }
  return Math.round(sisa / 1000);
}
