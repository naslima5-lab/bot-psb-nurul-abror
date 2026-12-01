// Mengirim kontak + sesi WhatsApp dari laptop ke server utama (Hugging Face).
// Pakai sekali setelah Space selesai dibuat, supaya server langsung memakai
// tautan WhatsApp yang sudah ada (tanpa scan QR lagi).
//
// Jalankan:
//   node --env-file=.env skrip/dorong-cadangan.mjs https://nama-space.hf.space
import fs from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const AKAR = join(dirname(fileURLToPath(import.meta.url)), "..");
const alamat = String(process.argv[2] || process.env.REMOTE_SYNC_URL || "").replace(/\/+$/, "");
const rahasia = process.env.SYNC_SECRET || process.env.TELEGRAM_BOT_TOKEN || "";

if (!alamat) {
  console.error("Alamat server belum diberikan. Contoh: node --env-file=.env skrip/dorong-cadangan.mjs https://nama-space.hf.space");
  process.exit(1);
}
if (!rahasia) {
  console.error("SYNC_SECRET (atau TELEGRAM_BOT_TOKEN) belum ada di .env");
  process.exit(1);
}

const daftar = ["data/kontak.json", "data/jadwal-terkirim.json", "sesi-wa/creds.json"];
try {
  for (const nama of fs.readdirSync(join(AKAR, "sesi-wa"))) {
    if (nama.endsWith(".json")) daftar.push(`sesi-wa/${nama}`);
  }
} catch {
  console.log("Folder sesi-wa belum ada: hanya kontak yang dikirim.");
}

const berkas = {};
for (const relatif of daftar) {
  try {
    berkas[relatif] = fs.readFileSync(join(AKAR, relatif)).toString("base64");
  } catch {
    // berkas tidak ada: lewati
  }
}

const jumlah = Object.keys(berkas).length;
if (!jumlah) {
  console.error("Tidak ada berkas yang bisa dikirim.");
  process.exit(1);
}

console.log(`Mengirim ${jumlah} berkas ke ${alamat} ...`);
const res = await fetch(`${alamat}/sync/import`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-sync-secret": rahasia },
  body: JSON.stringify({ berkas }),
  signal: AbortSignal.timeout(120_000),
});

const teks = await res.text();
console.log(`status: ${res.status}`);
console.log(teks.slice(0, 400));
if (res.ok) {
  console.log("\nSelesai. Sekarang Restart Space (Settings > Restart), lalu buka halaman utamanya.");
  console.log("Bila muncul status tersambung, laptop sudah boleh dimatikan.");
}
