// Patch kecil untuk Baileys: sejak Februari 2026 WhatsApp menolak platform WEB
// saat penautan perangkat baru (error 405 Connection Failure). Solusinya memakai
// platform MACOS. Skrip ini dijalankan otomatis oleh `npm start`.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const AKAR = join(import.meta.dirname, "..");
const BERKAS = join(
  AKAR,
  "node_modules",
  "@whiskeysockets",
  "baileys",
  "lib",
  "Utils",
  "validate-connection.js"
);

if (!existsSync(BERKAS)) {
  console.log("[patch-baileys] Baileys belum terpasang, jalankan dulu: npm install");
  process.exit(0);
}

const isi = readFileSync(BERKAS, "utf8");

if (isi.includes("UserAgent.Platform.MACOS")) {
  console.log("[patch-baileys] sudah dipatch, lanjut.");
  process.exit(0);
}

const lama = `platform: config.browser[1].toLocaleLowerCase().includes('android')
            ? proto.ClientPayload.UserAgent.Platform.ANDROID
            : proto.ClientPayload.UserAgent.Platform.WEB,`;

const baru = `platform: config.browser[1].toLocaleLowerCase().includes('android')
            ? proto.ClientPayload.UserAgent.Platform.ANDROID
            : config.browser[0] === 'Mac OS'
                ? proto.ClientPayload.UserAgent.Platform.MACOS
                : proto.ClientPayload.UserAgent.Platform.WEB,`;

if (!isi.includes(lama)) {
  console.warn("[patch-baileys] pola tidak ditemukan (versi Baileys berbeda) — dilewati.");
  process.exit(0);
}

writeFileSync(BERKAS, isi.replace(lama, baru));
console.log("[patch-baileys] patch platform MACOS diterapkan.");
