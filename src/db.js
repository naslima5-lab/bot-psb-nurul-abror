// Penyimpanan kontak sederhana (file JSON). Cukup untuk ratusan-ribuan kontak.
import fs from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DIR_DATA } from "./lokasi.js";

const DIR = pathToFileURL(DIR_DATA.endsWith("/") || DIR_DATA.endsWith("\\") ? DIR_DATA : `${DIR_DATA}/`);
const FILE = pathToFileURL(join(DIR_DATA, "kontak.json"));
const FILE_JADWAL = pathToFileURL(join(DIR_DATA, "jadwal-mengajar.json"));
const FILE_TAGIHAN = pathToFileURL(join(DIR_DATA, "tagihan.json"));
const FILE_KIRIM_TERJADWAL = pathToFileURL(join(DIR_DATA, "kirim-terjadwal.json"));
const FILE_ATURAN = pathToFileURL(join(DIR_DATA, "aturan-kategori.json"));
let data = {};
let jadwalData = {};
let tagihanData = {};
let kirimTerjadwalData = {};

// Baca file dengan aman: buang BOM (Notepad/Excel/PowerShell bisa menambahkannya),
// dan bila isinya rusak, simpan salinannya dulu agar data tidak hilang diam-diam.
function muat() {
  let teks;
  try {
    teks = fs.readFileSync(FILE, "utf8");
  } catch {
    return {}; // file belum ada: wajar pada pemakaian pertama
  }
  teks = teks.replace(/^\uFEFF/, "").trim();
  if (!teks) return {};
  try {
    return JSON.parse(teks);
  } catch (e) {
    const cadangan = pathToFileURL(join(DIR_DATA, `kontak.rusak-${Date.now()}.json`));
    try { fs.copyFileSync(FILE, cadangan); } catch { /* abaikan */ }
    console.error(`[db] data/kontak.json tidak bisa dibaca: ${e.message}`);
    console.error(`[db] Salinannya disimpan sebagai ${cadangan.pathname}. Bot mulai dengan daftar kosong;`);
    console.error("[db] periksa file cadangan itu untuk memulihkan kontak.");
    return {};
  }
}

function muatJadwal() {
  try {
    const teks = fs.readFileSync(FILE_JADWAL, "utf8").replace(/^\uFEFF/, "").trim();
    return teks ? JSON.parse(teks) : {};
  } catch {
    return {};
  }
}

function muatTagihan() {
  try {
    const teks = fs.readFileSync(FILE_TAGIHAN, "utf8").replace(/^\uFEFF/, "").trim();
    return teks ? JSON.parse(teks) : {};
  } catch {
    return {};
  }
}

function muatKirimTerjadwal() {
  try {
    const teks = fs.readFileSync(FILE_KIRIM_TERJADWAL, "utf8").replace(/^\uFEFF/, "").trim();
    return teks ? JSON.parse(teks) : {};
  } catch {
    return {};
  }
}

data = muat();
jadwalData = muatJadwal();
tagihanData = muatTagihan();
kirimTerjadwalData = muatKirimTerjadwal();

// Muat ulang semua data dari disk (dipakai setelah pemulihan cadangan awan).
export function muatUlang() {
  data = muat();
  jadwalData = muatJadwal();
  tagihanData = muatTagihan();
  kirimTerjadwalData = muatKirimTerjadwal();
}

// Aturan pengelompokan kategori (perintah dari admin, dipakai AI saat klasifikasi).
// SENGAJA KOSONG: admin menulis sendiri dengan gaya/bahasa masing-masing.
const ATURAN_DEFAULT = "";
export function ambilAturan() {
  try { return fs.readFileSync(FILE_ATURAN, "utf8").replace(/^\uFEFF/, "").trim(); } catch { return ATURAN_DEFAULT; }
}
export function simpanAturan(teks) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE_ATURAN, String(teks || "").trim());
}

function simpan() {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

function simpanJadwal() {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE_JADWAL, JSON.stringify(jadwalData, null, 2));
}

function simpanTagihan() {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE_TAGIHAN, JSON.stringify(tagihanData, null, 2));
}

function simpanKirimTerjadwal() {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE_KIRIM_TERJADWAL, JSON.stringify(kirimTerjadwalData, null, 2));
}

const kunci = (ch, id) => `${ch}:${id}`;
const KATEGORI_VALID = ["CALON_SANTRI", "WALI_SANTRI", "GURU", "ALUMNI", "DONATUR"];

export function ambil(ch, id) { return data[kunci(ch, id)]; }
export function semua() { return Object.values(data); }

export function catatMasuk(ch, id, { nama = "", pertanyaan = "" } = {}) {
  const k = kunci(ch, id);
  const c = data[k] ?? {
    channel: ch, id: String(id), nama: "", izin: true, berhenti: false,
    sumber: "chat", dibuat: Date.now(), terakhirMasuk: 0, terakhirFollowup: 0,
    jumlahFollowup: 0, tanpaBalasan: 0, riwayatKirim: [], lead: {},
    kode: "", keterangan: "",
  };
  c.terakhirMasuk = Date.now();
  c.tanpaBalasan = 0; // dia membalas, jadi hitungan di-reset
  if (nama && !c.nama) c.nama = nama;
  if (pertanyaan) c.pertanyaanTerakhir = pertanyaan.slice(0, 200);
  data[k] = c;
  simpan();
  return c;
}

export function ubah(ch, id, patch) {
  const c = data[kunci(ch, id)];
  if (!c) return;
  Object.assign(c, patch);
  simpan();
}

// Hapus permanen kontak dari daftar (dipakai saat nomor tidak aktif di WhatsApp).
export function hapusKontak(ch, id) {
  const k = kunci(ch, id);
  if (!data[k]) return false;
  delete data[k];
  simpan();
  return true;
}

// Simpan kontak baru (atau timpa yang sudah ada) dari data lengkap.
export function simpanKontak(item) {
  const k = kunci(item.channel, item.id);
  data[k] = item;
  simpan();
  return item;
}

// Cek apakah kontak masih ada di daftar.
export function kontakAda(ch, id) { return !!data[kunci(ch, id)]; }

// Kembalikan kontak yang terlanjur dihapus (dari data antrian).
export function kembalikanKontak(ch, id, nama = "") {
  const k = kunci(ch, id);
  if (data[k]) return false;
  data[k] = {
    channel: ch, id: String(id), nama: nama || "", izin: true, berhenti: false,
    sumber: "pulih", dibuat: Date.now(), terakhirMasuk: 0, terakhirFollowup: 0,
    jumlahFollowup: 0, tanpaBalasan: 0, riwayatKirim: [], lead: {},
    kode: "", keterangan: "", tidakAktif: false,
  };
  simpan();
  return true;
}

// Jadwal Mengajar Functions
export function jadwalSemua() { return Object.values(jadwalData); }
export function jadwalAmbil(id) { return jadwalData[id]; }
export function jadwalSimpan(item) {
  const id = item.id || `jdw_${Date.now()}`;
  jadwalData[id] = { ...item, id, dibuat: jadwalData[id]?.dibuat || Date.now(), diperbarui: Date.now() };
  simpanJadwal();
  return jadwalData[id];
}
export function jadwalHapus(id) {
  delete jadwalData[id];
  simpanJadwal();
}

// Tagihan Functions
export function tagihanSemua() { return Object.values(tagihanData); }
export function tagihanAmbil(id) { return tagihanData[id]; }
export function tagihanSimpan(item) {
  const id = item.id || `tgh_${Date.now()}`;
  tagihanData[id] = { ...item, id, dibuat: tagihanData[id]?.dibuat || Date.now(), diperbarui: Date.now() };
  simpanTagihan();
  return tagihanData[id];
}
export function tagihanHapus(id) {
  delete tagihanData[id];
  simpanTagihan();
}

// Kirim Terjadwal Functions
export function kirimTerjadwalSemua() { return Object.values(kirimTerjadwalData); }
export function kirimTerjadwalAmbil(id) { return kirimTerjadwalData[id]; }
export function kirimTerjadwalSimpan(item) {
  const id = item.id || `ktj_${Date.now()}`;
  kirimTerjadwalData[id] = { ...item, id, dibuat: kirimTerjadwalData[id]?.dibuat || Date.now(), diperbarui: Date.now() };
  simpanKirimTerjadwal();
  return kirimTerjadwalData[id];
}
export function kirimTerjadwalHapus(id) {
  delete kirimTerjadwalData[id];
  simpanKirimTerjadwal();
}

// Impor kontak hanya jika sudah ada persetujuan (izin = ya)
export function imporCsv() {
  let teks;
  try { teks = fs.readFileSync(new URL("../kontak-import.csv", import.meta.url), "utf8"); }
  catch { return 0; }
  teks = teks.replace(/^\uFEFF/, "");
  let baru = 0;
  for (const baris of teks.split(/\r?\n/)) {
    const b = baris.trim();
    if (!b || b.startsWith("#") || b.toLowerCase().startsWith("nomor")) continue;
    const [nomorMentah, nama = "", izin = "", kode = "", keterangan = ""] = b.split(",").map((s) => s.trim());
    if (izin.toLowerCase() !== "ya") continue; // wajib ada persetujuan
    let nomor = nomorMentah.replace(/\D/g, "");
    if (nomor.startsWith("0")) nomor = "62" + nomor.slice(1);
    if (nomor.length < 10) continue;
    const k = kunci("whatsapp", nomor);
    if (data[k]) continue;
    const kodeBersih = kode.toUpperCase();
    if (kodeBersih && !KATEGORI_VALID.includes(kodeBersih)) {
      console.warn(`[impor] Kode kategori tidak valid: ${kode}, diabaikan`);
    }
    data[k] = {
      channel: "whatsapp", id: nomor, nama, izin: true, berhenti: false,
      sumber: "impor", dibuat: Date.now(), terakhirMasuk: 0, terakhirFollowup: 0,
      jumlahFollowup: 0, tanpaBalasan: 0, riwayatKirim: [], lead: {},
      kode: KATEGORI_VALID.includes(kodeBersih) ? kodeBersih : "",
      keterangan: keterangan || "",
    };
    baru++;
  }
  if (baru) simpan();
  return baru;
}

export function imporCsvManual(teks) {
  teks = teks.replace(/^\uFEFF/, "");
  let baru = 0;
  for (const baris of teks.split(/\r?\n/)) {
    const b = baris.trim();
    if (!b || b.startsWith("#") || b.toLowerCase().startsWith("nomor")) continue;
    const [nomorMentah, nama = "", izin = "", kode = "", keterangan = ""] = b.split(",").map((s) => s.trim());
    if (izin.toLowerCase() !== "ya") continue;
    let nomor = nomorMentah.replace(/\D/g, "");
    if (nomor.startsWith("0")) nomor = "62" + nomor.slice(1);
    if (nomor.length < 10) continue;
    const k = kunci("whatsapp", nomor);
    if (data[k]) continue;
    const kodeBersih = kode.toUpperCase();
    if (kodeBersih && !KATEGORI_VALID.includes(kodeBersih)) {
      console.warn(`[impor] Kode kategori tidak valid: ${kode}, diabaikan`);
    }
    data[k] = {
      channel: "whatsapp", id: nomor, nama, izin: true, berhenti: false,
      sumber: "impor", dibuat: Date.now(), terakhirMasuk: 0, terakhirFollowup: 0,
      jumlahFollowup: 0, tanpaBalasan: 0, riwayatKirim: [], lead: {},
      kode: KATEGORI_VALID.includes(kodeBersih) ? kodeBersih : "",
      keterangan: keterangan || "",
    };
    baru++;
  }
  if (baru) simpan();
  return baru;
}

const KATA_STOP = ["berhenti", "stop", "unsubscribe", "jangan kirim lagi", "stop info"];
const KATA_MULAI = ["lanjut", "mulai", "subscribe", "lanjutkan info"];

// Impor array kontak (mis. hasil ekstraksi AI). Mengembalikan { baru, dilewati }.
export function imporKontakArray(items) {
  let baru = 0;
  let dilewati = 0;
  for (const it of (items || [])) {
    let channel = (it.channel || "whatsapp").toLowerCase().includes("telegram") ? "telegram" : "whatsapp";
    let id = String(it.id || it.nomor || "").replace(/\D/g, "");
    if (channel === "whatsapp") {
      if (id.startsWith("0")) id = "62" + id.slice(1);
      if (!id.startsWith("62")) id = "62" + id;
      if (id.length < 10) { dilewati++; continue; }
    } else {
      id = String(it.id || it.nomor || "").trim();
      if (!id) { dilewati++; continue; }
    }
    const k = kunci(channel, id);
    if (data[k]) { dilewati++; continue; }
    const kodeBersih = String(it.kode || "").toUpperCase().trim();
    data[k] = {
      channel, id, nama: String(it.nama || "").trim(),
      izin: true, berhenti: false,
      sumber: "impor-ai", dibuat: Date.now(), terakhirMasuk: 0, terakhirFollowup: 0,
      jumlahFollowup: 0, tanpaBalasan: 0, riwayatKirim: [], lead: {},
      kode: KATEGORI_VALID.includes(kodeBersih) ? kodeBersih : "",
      keterangan: String(it.keterangan || "").trim(),
    };
    baru++;
  }
  if (baru) simpan();
  return { baru, dilewati };
}

// Ambil kontak yang belum punya kategori (untuk diklasifikasi AI).
export function kontakBelumDiklasifikasi(limit = 40) {
  return Object.entries(data)
    .filter(([k, c]) => !c.kode && !c.berhenti)
    .slice(0, limit)
    .map(([k, c]) => ({ kunci: k, nama: c.nama || "", keterangan: c.keterangan || "" }));
}

// Set kategori satu kontak berdasarkan kunci "channel:id".
export function setKodeKontak(kunci, kode) {
  const c = data[kunci];
  if (!c) return false;
  c.kode = KATEGORI_VALID.includes(kode) ? kode : "";
  simpan();
  return true;
}

// Hitung kontak yang belum berkategori.
export function jumlahBelumDiklasifikasi() {
  return Object.values(data).filter((c) => !c.kode && !c.berhenti).length;
}

export function deteksiPerintah(teks) {
  const t = teks.trim().toLowerCase();
  if (KATA_STOP.includes(t)) return "stop";
  if (KATA_MULAI.includes(t)) return "start";
  return null;
}

export function ringkasan() {
  const k = semua();
  const seminggu = Date.now() - 7 * 24 * 3600e3;
  return {
    total: k.length,
    telegram: k.filter((c) => c.channel === "telegram").length,
    whatsapp: k.filter((c) => c.channel === "whatsapp").length,
    berhenti: k.filter((c) => c.berhenti).length,
    aktif7hari: k.filter((c) => c.terakhirMasuk > seminggu).length,
    leads: k.filter((c) => c.lead && (c.lead.nama_calon || c.lead.jenjang)),
    byKode: KATEGORI_VALID.reduce((acc, kat) => {
      acc[kat] = k.filter((c) => c.kode === kat).length;
      return acc;
    }, {}),
  };
}

export function filterKontak({ channel, kode, izin, berhenti }) {
  return Object.values(data).filter(c => {
    if (channel && c.channel !== channel) return false;
    if (kode && c.kode !== kode) return false;
    if (izin !== undefined && c.izin !== izin) return false;
    if (berhenti !== undefined && c.berhenti !== berhenti) return false;
    return true;
  });
}
