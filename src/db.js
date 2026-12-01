// Penyimpanan kontak sederhana (file JSON). Cukup untuk ratusan-ribuan kontak.
import fs from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DIR_DATA } from "./lokasi.js";

const DIR = pathToFileURL(DIR_DATA.endsWith("/") || DIR_DATA.endsWith("\\") ? DIR_DATA : `${DIR_DATA}/`);
const FILE = pathToFileURL(join(DIR_DATA, "kontak.json"));
let data = {};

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

data = muat();

function simpan() {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

const kunci = (ch, id) => `${ch}:${id}`;

export function ambil(ch, id) { return data[kunci(ch, id)]; }
export function semua() { return Object.values(data); }

export function catatMasuk(ch, id, { nama = "", pertanyaan = "" } = {}) {
  const k = kunci(ch, id);
  const c = data[k] ?? {
    channel: ch, id: String(id), nama: "", izin: true, berhenti: false,
    sumber: "chat", dibuat: Date.now(), terakhirMasuk: 0, terakhirFollowup: 0,
    jumlahFollowup: 0, tanpaBalasan: 0, riwayatKirim: [], lead: {},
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
    const [nomorMentah, nama = "", izin = ""] = b.split(",").map((s) => s.trim());
    if (izin.toLowerCase() !== "ya") continue; // wajib ada persetujuan
    let nomor = nomorMentah.replace(/\D/g, "");
    if (nomor.startsWith("0")) nomor = "62" + nomor.slice(1);
    if (nomor.length < 10) continue;
    const k = kunci("whatsapp", nomor);
    if (data[k]) continue;
    data[k] = {
      channel: "whatsapp", id: nomor, nama, izin: true, berhenti: false,
      sumber: "impor", dibuat: Date.now(), terakhirMasuk: 0, terakhirFollowup: 0,
      jumlahFollowup: 0, tanpaBalasan: 0, riwayatKirim: [], lead: {},
    };
    baru++;
  }
  if (baru) simpan();
  return baru;
}

const KATA_STOP = ["berhenti", "stop", "unsubscribe", "jangan kirim lagi", "stop info"];
const KATA_MULAI = ["lanjut", "mulai", "subscribe", "lanjutkan info"];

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
  };
}
