// Cadangan awan: menyalin kontak + sesi WhatsApp ke repo dataset Hugging Face.
// Gunanya: server gratis (Render) kehilangan isi disk setiap restart, jadi sesi
// WhatsApp dipulihkan otomatis tanpa perlu memindai QR lagi.
//
// Aktif bila HF_TOKEN dan HF_BACKUP_REPO terisi.
import fs from "node:fs";
import { dirname, join } from "node:path";
import { DIR_DATA, DIR_SESI } from "./lokasi.js";

const TOKEN = (process.env.HF_TOKEN || "").trim();
const REPO = (process.env.HF_BACKUP_REPO || "").trim();
export const AKTIF = Boolean(TOKEN && REPO);

const API = "https://huggingface.co/api/datasets";
const RESOLVE = "https://huggingface.co/datasets";

const BERKAS_DATA = [
  "kontak.json",
  "jadwal-terkirim.json",
  "jadwal-mengajar.json",
  "tagihan.json",
  "kirim-terjadwal.json",
  "google-token.json",
  "admin-users.json",
  "admin-log.json",
  "antrean-kirim.json",
  "aturan-kategori.json",
];
const MANIFEST = "awan/daftar.json";

function daftarLokal() {
  const hasil = [];
  for (const nama of BERKAS_DATA) {
    const jalur = join(DIR_DATA, nama);
    if (fs.existsSync(jalur)) hasil.push({ rel: `data/${nama}`, isi: fs.readFileSync(jalur) });
  }
  try {
    for (const nama of fs.readdirSync(DIR_SESI)) {
      if (!nama.endsWith(".json")) continue;
      hasil.push({ rel: `sesi-wa/${nama}`, isi: fs.readFileSync(join(DIR_SESI, nama)) });
    }
  } catch {
    // sesi belum ada
  }
  return hasil;
}

async function daftarAwan() {
  // Daftar berkas diambil dari manifest yang ikut diunggah (API pohon Hugging Face
  // hanya mengembalikan 1000 entri pertama, sedangkan sesi WhatsApp bisa lebih).
  const res = await fetch(`${RESOLVE}/${REPO}/resolve/main/${MANIFEST}`, {
    headers: { authorization: `Bearer ${TOKEN}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`daftar berkas awan gagal (${res.status})`);
  const isi = await res.json();
  return Array.isArray(isi) ? isi.filter((p) => typeof p === "string") : [];
}

function jalurLokal(rel) {
  return rel.startsWith("data/")
    ? join(DIR_DATA, rel.slice("data/".length))
    : join(DIR_SESI, rel.slice("sesi-wa/".length));
}

// Dipanggil sebelum WhatsApp dinyalakan: ambil berkas yang belum ada di disk.
// Diambil paralel (12 sekaligus) supaya server tidak lama menunggu saat menyala.
export async function pulihkan({ onLog = console.log, pararel = 12 } = {}) {
  if (!AKTIF) return 0;
  const jalurAwan = await daftarAwan();
  const belum = jalurAwan
    .filter((p) => p.startsWith("data/") || p.startsWith("sesi-wa/"))
    .filter((rel) => !fs.existsSync(jalurLokal(rel)));
  if (!belum.length) return 0;

  let dipulihkan = 0;
  let gagal = 0;
  let posisi = 0;

  const pekerja = async () => {
    while (posisi < belum.length) {
      const rel = belum[posisi++];
      const lokal = jalurLokal(rel);
      try {
        const res = await fetch(`${RESOLVE}/${REPO}/resolve/main/${rel}`, {
          headers: { authorization: `Bearer ${TOKEN}` },
          signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) {
          gagal += 1;
          continue;
        }
        const isi = Buffer.from(await res.arrayBuffer());
        fs.mkdirSync(dirname(lokal), { recursive: true });
        fs.writeFileSync(lokal, isi);
        dipulihkan += 1;
      } catch {
        gagal += 1;
      }
    }
  };

  const jumlah = Math.min(Math.max(pararel, 1), belum.length);
  await Promise.all(Array.from({ length: jumlah }, () => pekerja()));

  if (dipulihkan) onLog(`[awan] ${dipulihkan} berkas dipulihkan dari cadangan (kontak/sesi WhatsApp).`);
  if (gagal) onLog(`[awan] ${gagal} berkas gagal dipulihkan (akan dicoba saat menyala berikutnya).`);
  return dipulihkan;
}

export async function cadangkan({ onLog = console.log, paksa = false } = {}) {
  if (!AKTIF) return 0;
  const berkas = daftarLokal();
  if (!berkas.length) return 0;
  const hasil = berkas
    .filter((b) => paksa || sidik(b.isi) !== terakhir.get(b.rel))
    .map((b) => ({ path: b.rel, encoding: "base64", content: b.isi.toString("base64") }));
  if (!hasil.length) return 0;

  // Daftar lengkap berkas, dipakai saat memulihkan (tanpa perlu menelusuri API pohon).
  const daftar = JSON.stringify(berkas.map((b) => b.rel));
  hasil.push({
    path: MANIFEST,
    encoding: "base64",
    content: Buffer.from(daftar, "utf8").toString("base64"),
  });

  const res = await fetch(`${API}/${REPO}/commit/main`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ summary: `cadangan otomatis ${new Date().toISOString()}`, files: hasil }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`unggah cadangan gagal (${res.status})`);

  for (const b of berkas) terakhir.set(b.rel, sidik(b.isi));
  onLog(`[awan] ${hasil.length} berkas dicadangkan ke ${REPO}`);
  return hasil.length;
}

const terakhir = new Map();
let sidik = (buf) => `${buf.length}-${buf.subarray(0, 32).toString("hex")}`;

let timer = null;
export function mulaiCadangan({ jedaMs = 15 * 60e3, onLog = console.log } = {}) {
  if (!AKTIF) return;
  onLog(`[awan] cadangan otomatis aktif ke ${REPO} (tiap ${Math.round(jedaMs / 60000)} menit)`);
  const jalan = () =>
    cadangkan({ onLog }).catch((e) => onLog(`[awan] gagal mencadangkan: ${e.message}`));
  setTimeout(jalan, 30_000);
  timer = setInterval(jalan, jedaMs);
  if (timer.unref) timer.unref();
}

export function akhiriCadangan() {
  if (timer) clearInterval(timer);
  timer = null;
}
