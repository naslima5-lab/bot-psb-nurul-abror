import { startTelegram, stopTelegram } from "./src/telegram.js";
import { startWhatsApp } from "./src/whatsapp.js";
import { startWhatsAppGratis, stopWhatsAppGratis, siapKirim, gambarQrTerkini } from "./src/whatsapp-gratis.js";
import { mulaiFollowup, stopFollowup } from "./src/followup.js";
import { mulaiAntrean, stopAntrean } from "./src/antrean.js";
import { mulaiServer } from "./src/server.js";
import { mulaiStandby } from "./src/standby.js";
import { modelTerpakai } from "./src/ai.js";
import { AKTIF as AWAN_AKTIF, pulihkan, mulaiCadangan, cadangkan } from "./src/simpan-awan.js";

// Jangan biarkan satu error kecil mematikan seluruh bot.
process.on("unhandledRejection", (e) => {
  console.error("[unhandledRejection]", e?.message ?? e);
});
process.on("uncaughtException", (e) => {
  console.error("[uncaughtException]", e?.message ?? e);
});

// primary  = menjalankan semuanya di mesin ini (laptop atau Hugging Face)
// standby  = menunggu; hanya mengambil alih bila server utama mati
const MODE = String(process.env.MODE_SERVER || "primary").toLowerCase();
const REMOTE = String(process.env.REMOTE_SYNC_URL || "").trim();
const SIAGA = MODE === "standby" && Boolean(REMOTE);

console.log("============================================================");
console.log("  BOT PSB - PONDOK PESANTREN NURUL ABROR");
console.log(`  Mode: ${SIAGA ? "STANDBY (menunggu server utama)" : "PRIMARY (aktif di mesin ini)"}`);
console.log("============================================================");

function nyalakanBot() {
  startTelegram();
  startWhatsApp();
  startWhatsAppGratis();
  mulaiFollowup();
  mulaiAntrean();
}

async function matikanBot() {
  stopFollowup();
  stopAntrean();
  await stopTelegram();
  await stopWhatsAppGratis();
}

// Sebelum apa pun menyentuh data: pulihkan kontak + sesi dari cadangan awan bila
// disk server masih kosong (misalnya server gratis baru selesai restart), lalu
// muat ulang data ke memori agar dashboard langsung menampilkan kontak yang pulih.
if (AWAN_AKTIF) {
  try {
    await pulihkan({ onLog: (m) => console.log(m) });
  } catch (e) {
    console.log(`[awan] pemulihan dilewati: ${e.message}`);
  }
}
const { muatUlang } = await import("./src/db.js");
muatUlang();

// Halaman QR + /health + /sync selalu hidup, baik di laptop maupun di server.
mulaiServer({ siapKirim, gambarQrTerkini, mode: SIAGA ? "standby" : "primary" });

if (SIAGA) {
  mulaiStandby({
    alamat: REMOTE,
    nyalakanLokal: nyalakanBot,
    matikanLokal: matikanBot,
    onLog: (m) => console.log(m),
  });
} else {
  if (MODE === "standby" && !REMOTE) {
    console.log("Catatan: MODE_SERVER=standby tetapi REMOTE_SYNC_URL masih kosong,");
    console.log("jadi bot tetap berjalan penuh di mesin ini sampai alamat server diisi.");
  }
  nyalakanBot();
  if (AWAN_AKTIF) mulaiCadangan({ onLog: (m) => console.log(m) });

  // Render gratis mematikan service setelah 15 menit tanpa kunjungan HTTP.
  // Server memanggil alamat publiknya sendiri tiap 10 menit supaya tetap bangun.
  const ALAMAT_PUBLIK = String(process.env.RENDER_EXTERNAL_URL || "").trim();
  if (ALAMAT_PUBLIK) {
    const jaga = setInterval(() => {
      fetch(`${ALAMAT_PUBLIK}/health`).catch(() => {});
    }, 10 * 60e3);
    if (jaga.unref) jaga.unref();
    console.log(`[jaga] memanggil ${ALAMAT_PUBLIK}/health tiap 10 menit agar tidak tidur`);
  }

  console.log(`Model AI: ${modelTerpakai()}`);
}

let sedangMati = false;
async function matikan(sinyal) {
  if (sedangMati) return;
  sedangMati = true;
  console.log(`\nMenerima ${sinyal}, mematikan bot dengan rapi...`);
  if (AWAN_AKTIF) {
    try {
      await cadangkan({ onLog: (m) => console.log(m) });
    } catch (e) {
      console.log(`[awan] cadangan terakhir gagal: ${e.message}`);
    }
  }
  await matikanBot();
  setTimeout(() => process.exit(0), 500);
}
process.on("SIGINT", () => matikan("SIGINT"));
process.on("SIGTERM", () => matikan("SIGTERM"));
