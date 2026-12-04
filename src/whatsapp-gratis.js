// WhatsApp GRATIS lewat WhatsApp Web (Baileys) — tanpa Meta API, tanpa biaya.
// Sesi tersimpan di folder ./sesi-wa, jadi cukup scan QR sekali.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  makeCacheableSignalKeyStore,
  Browsers,
} from "@whiskeysockets/baileys";
import qrcode from "qrcode-terminal";
import QRCode from "qrcode";
import { tanganiPesan } from "./pesan.js";
import { aktifkanJedaAdmin, sedangDijeda } from "./jeda-admin.js";
import { notifyAdmin } from "./telegram.js";
import { brosurUntuk } from "./brosur.js";
import { DIR_SESI } from "./lokasi.js";

const AKAR = join(dirname(fileURLToPath(import.meta.url)), "..");
const FOLDER_SESI = DIR_SESI;
const FOOTER = "\n\nBalas *BERHENTI* jika tidak ingin menerima info lagi.";
const BATAS_PESAN = 3500; // beri ruang untuk footer
const JEDA_KIRIM_MS = 2500;

// Logger senyap: Baileys butuh objek logger, tapi kita tidak ingin terminal penuh.
const logger = {
  level: "silent",
  child() { return logger; },
  trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {},
};

let sock = null;
let sedangMenyambung = false;
let percobaan = 0;
let kodeTerkirim = false; // kode tautan sudah dikirim ke Telegram panitia

// Nama tampilan WhatsApp (bisa diganti via env NAMA_WA).
const NAMA_WA = process.env.NAMA_WA || "WA Resmi PSB";
let qrTerakhir = null; // QR mentah terbaru (untuk dikirim sebagai gambar saat /qr)
const tertunda = new Map(); // jid -> promise kirim, agar balasan berurutan

const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- simulasi mengetik
const JEDA_DASAR = 4000; // 4 detik

// Lama "mengetik" mengikuti panjang jawaban, maksimal tambahan 5 detik.
function lamaMengetik(panjangTeks) {
  return JEDA_DASAR + Math.min(String(panjangTeks || "").length * 25, 5000);
}

// WhatsApp hanya menampilkan "sedang menulis" beberapa detik, jadi statusnya
// diperbarui berkala sampai waktunya habis.
async function simulasiMengetik(jid, panjangTeks) {
  const total = lamaMengetik(panjangTeks);
  const mulai = Date.now();
  for (;;) {
    await sock?.sendPresenceUpdate("composing", jid).catch(() => {});
    const sisa = total - (Date.now() - mulai);
    if (sisa <= 0) break;
    await tidur(Math.min(4000, sisa));
  }
}

// ---------------------------------------------------------------- util
function ambilTeks(msg) {
  const m = msg.message;
  if (!m) return "";
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.buttonsResponseMessage?.selectedButtonId ||
    m.listResponseMessage?.singleSelectReply?.selectedRowId ||
    m.templateButtonReplyMessage?.selectedId ||
    ""
  ).trim();
}

// "628170171071:3@s.whatsapp.net" -> "628170171071" (buang akhiran perangkat)
const jidKeNomor = (jid) =>
  String(jid || "").split("@")[0].split(":")[0].replace(/\D/g, "");

function rapikan(teks) {
  return String(teks || "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
}

function pecah(teks, batas = BATAS_PESAN) {
  if (teks.length <= batas) return [teks];
  const hasil = [];
  let sisa = teks;
  while (sisa.length > batas) {
    let potong = sisa.lastIndexOf("\n\n", batas);
    if (potong < batas * 0.5) potong = sisa.lastIndexOf("\n", batas);
    if (potong < batas * 0.5) potong = sisa.lastIndexOf(" ", batas);
    if (potong <= 0) potong = batas;
    hasil.push(sisa.slice(0, potong).trim());
    sisa = sisa.slice(potong).trim();
  }
  if (sisa) hasil.push(sisa);
  return hasil.filter(Boolean);
}

const sudahDiproses = new Set();
function sudahAda(id) {
  if (!id) return false;
  if (sudahDiproses.has(id)) return true;
  sudahDiproses.add(id);
  if (sudahDiproses.size > 3000) sudahDiproses.clear();
  return false;
}

// ---------------------------------------------------------------- kirim
// Id pesan yang dikirim bot sendiri, supaya balasan manual panitia dari HP
// (msg.key.fromMe) tidak tertukar dengan pesan bot.
const pesanBot = new Set();
function tandaiPesanBot(id) {
  if (!id) return;
  pesanBot.add(id);
  if (pesanBot.size > 800) pesanBot.clear();
}

async function kirimWA(jid, isi, opsi = {}) {
  const hasil = await sock.sendMessage(jid, isi, opsi);
  tandaiPesanBot(hasil?.key?.id);
  return hasil;
}

export function siapKirim() {
  return Boolean(sock);
}

// Minta kode tautan baru (dipakai perintah /tautkan di Telegram).
export async function kodeTautanBaru() {
  const nomorTautan = String(process.env.WA_PAIRING_NUMBER || "").replace(/\D/g, "");
  if (!nomorTautan) throw new Error("WA_PAIRING_NUMBER belum diisi di .env");
  // Tunggu koneksi siap (QR pertama butuh beberapa detik).
  for (let i = 0; i < 40 && !sock?.ws?.isOpen; i++) await tidur(500);
  if (!sock?.ws?.isOpen) throw new Error("Koneksi WhatsApp belum siap, tunggu sebentar lalu kirim /tautkan lagi.");
  const kode = String(await sock.requestPairingCode(nomorTautan));
  return {
    kode: kode.length === 8 ? `${kode.slice(0, 4)}-${kode.slice(4)}` : kode,
    nomor: nomorTautan,
  };
}

// QR terbaru sebagai gambar PNG (dipakai perintah /qr di Telegram).
export async function gambarQrTerkini() {
  if (!qrTerakhir) return null;
  return QRCode.toBuffer(qrTerakhir, { width: 760, margin: 2, errorCorrectionLevel: "M" });
}

const KETERANGAN_QR =
  "Scan gambar ini dengan WhatsApp nomor 08170171071:\n" +
  "WhatsApp > Perangkat Tertaut > Tautkan Perangkat > Scan QR.\n\n" +
  "QR hanya berlaku ±20-60 detik. Bila kedaluwarsa, kirim /qr untuk gambar baru, " +
  "atau /tautkan untuk kode 8 digit.";

// Dipakai penjadwal (followup.js) saat mode gratis aktif.
// Mengembalikan array key pesan (untuk fitur tarik/recall).
export async function kirimWAGratis(ke, isi) {
  if (!sock) throw new Error(`${NAMA_WA} belum tersambung (belum scan QR)`);
  const jid = String(ke).includes("@") ? String(ke) : `${jidKeNomor(ke)}@s.whatsapp.net`;
  const teks = rapikan(isi);
  const bagian = pecah(teks);
  const keys = [];
  for (let i = 0; i < bagian.length; i++) {
    const isiBagian = i === bagian.length - 1 ? bagian[i] + FOOTER : bagian[i];
    const hasil = await kirimWA(jid, { text: isiBagian });
    if (hasil?.key) keys.push(hasil.key);
    if (i < bagian.length - 1) await tidur(800);
  }
  return keys;
}

// Kirim ke grup (dipakai antrean). Pakai sock internal. Mengembalikan key pesan.
export async function kirimWAGrup(jid, isi) {
  if (!sock) throw new Error("WhatsApp belum tersambung");
  await sock.sendPresenceUpdate("composing", jid);
  const hasil = await kirimWA(jid, { text: rapikan(isi) });
  return hasil?.key || null;
}

// Tarik pesan untuk semua (recall). key = { remoteJid, fromMe, id }.
export async function tarikPesan(jid, key) {
  if (!sock) throw new Error("WhatsApp belum tersambung");
  if (!key?.id) throw new Error("Key pesan tidak valid");
  await sock.sendMessage(jid, { delete: key });
  return true;
}

// Cek nomor terdaftar di WhatsApp (dipakai antrean). Pakai sock internal.
export async function cekNomorAktif(nomor) {
  if (!sock) throw new Error("WhatsApp belum tersambung");
  const r = await sock.onWhatsApp(String(nomor));
  const first = Array.isArray(r) ? r[0] : r;
  return !!first?.exists;
}

// Daftar grup WhatsApp (dipakai dashboard). Pakai sock internal.
export async function daftarGrupWA() {
  if (!sock) throw new Error("WhatsApp belum tersambung");
  const groups = await sock.groupFetchAllParticipating();
  return Object.values(groups).map((g) => ({
    id: g.id,
    subject: g.subject,
    participants: g.participants?.length || 0,
  }));
}

// ---------------------------------------------------------------- masuk
async function prosesPesan(msg) {
  if (!msg?.message) return;
  const jid = msg.key.remoteJid || "";
  if (!jid || jid === "status@broadcast" || jid.endsWith("@g.us") || jid.endsWith("@broadcast")) return;
  if (msg.message.protocolMessage || msg.message.senderKeyDistributionMessage) return;
  if (sudahAda(msg.key.id)) return;

  // Pesan KELUAR (fromMe):
  // - dikirim bot sendiri -> abaikan;
  // - dikirim manual oleh panitia dari HP -> bot mencatat jeda untuk chat itu,
  //   dan balasan panitia tidak diteruskan ke AI.
  if (msg.key.fromMe) {
    if (pesanBot.has(msg.key.id)) return;
    const teksAdmin = ambilTeks(msg);
    if (!teksAdmin) return;
    // Abaikan pesan lama yang ikut tersinkron saat WhatsApp baru tersambung.
    const waktu = Number(msg.messageTimestamp) * 1000;
    if (waktu && Date.now() - waktu > 5 * 60 * 1000) return;
    const lama = aktifkanJedaAdmin("whatsapp", jid, teksAdmin);
    console.log(
      lama > 0
        ? `[wa] panitia membalas ${jidKeNomor(jid)}: bot diam ${Math.round(lama / 1000)} detik`
        : `[wa] panitia membalas ${jidKeNomor(jid)}: bot aktif kembali`
    );
    return;
  }

  const teks = ambilTeks(msg);
  const nomor = jidKeNomor(jid);
  const nama = msg.pushName || "";

  // Chat yang sedang dijeda panitia: bot benar-benar diam untuk chat ini saja.
  if (sedangDijeda("whatsapp", nomor)) return;

  if (!teks) {
    await kirimWA(jid, { text: "Maaf, kami hanya bisa membaca pesan teks. Silakan ketik pertanyaan Bapak/Ibu 🙏" }).catch(() => {});
    return;
  }

  try {
    const hasil = await tanganiPesan("whatsapp", nomor, nama, teks);
    if (!hasil) return; // panitia sedang menangani chat ini
    const { balasan, notif, kirimBrosurUmum, kirimBrosurBiaya } = hasil;
    await simulasiMengetik(jid, balasan);
    const bagian = pecah(rapikan(balasan));
    for (const [i, b] of bagian.entries()) {
      await kirimWA(jid, { text: b }, i === 0 ? { quoted: msg } : {});
      if (i < bagian.length - 1) await tidur(700);
    }

    // Brosur menyusul hanya bila memang ditanyakan (biaya / brosur umum).
    const brosur = brosurUntuk({ kirimBrosurUmum, kirimBrosurBiaya });
    if (brosur) {
      await tidur(1200);
      await kirimWA(jid, { image: fs.readFileSync(brosur.jalur), caption: brosur.keterangan }).catch((e) =>
        console.error("[wa] gagal kirim brosur:", e.message)
      );
    }

    for (const n of notif) await notifyAdmin(n);
  } catch (e) {
    console.error("Gagal membalas WhatsApp:", e.message);
    await kirimWA(jid, {
      text:
        "Mohon maaf, sedang ada gangguan sebentar 🙏 Silakan kirim ulang pesannya, " +
        "atau hubungi panitia langsung di WhatsApp 08170171071.",
    }).catch(() => {});
  }
}

// ---------------------------------------------------------------- koneksi
async function sambung() {
  if (sedangMenyambung) return;
  sedangMenyambung = true;

  try {
    fs.mkdirSync(FOLDER_SESI, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(FOLDER_SESI);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      logger,
      printQRInTerminal: false,
      // WAJIB platform Mac OS: sejak Feb 2026 WhatsApp menolak platform WEB
      // untuk penautan perangkat baru (error 405 Connection Failure).
      browser: Browsers.macOS("Chrome"),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: true,
    });

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", (u) => {
      const { connection, lastDisconnect, qr } = u;

      if (qr) {
        qrTerakhir = qr;
        console.log("\n============================================================");
        console.log("  SCAN QR WHATSAPP (nomor 08170171071)");
        console.log("  WhatsApp > Perangkat Tertaut > Tautkan Perangkat");
        console.log("  QR juga dikirim sebagai gambar ke Telegram panitia.");
        console.log("  Tanpa scan: kirim /tautkan ke bot untuk kode 8 digit.");
        console.log("============================================================\n");
        qrcode.generate(qr, { small: true });
        console.log("\nQR kedaluwarsa sekitar 20-60 detik. Bila gagal, QR baru muncul sendiri.\n");

        // Tidak dikirim otomatis tiap QR (bisa mengganggu); panitia memakai /qr saat siap.
        if (!kodeTerkirim) {
          kodeTerkirim = true;
          import("./telegram.js")
            .then(({ notifyAdmin }) =>
              notifyAdmin(
                "QR WhatsApp sudah siap. Bila sudah mau menautkan nomor, kirim /qr untuk menerima gambar QR, atau /tautkan untuk kode 8 digit."
              )
            )
            .catch(() => {});
        }
      }

      if (connection === "open") {
        percobaan = 0;
        const nomor = jidKeNomor(sock?.user?.id);
        console.log(`${NAMA_WA} tersambung ✅ (nomor ${nomor || "?"})`);
        notifyAdmin(`✅ ${NAMA_WA} tersambung pada nomor ${nomor || "?"}. Mulai sekarang pesan ${NAMA_WA} ikut dijawab.`).catch(() => {});
      }

      if (connection === "close") {
        const kode = lastDisconnect?.error?.output?.statusCode;
        const keluar = kode === DisconnectReason.loggedOut;
        sock = null;

        if (keluar) {
          console.warn("WhatsApp keluar dari perangkat. Hapus folder sesi-wa lalu jalankan ulang untuk scan QR baru.");
          notifyAdmin(`⚠️ Sesi ${NAMA_WA} terputus (logout). Buka terminal, lalu jalankan ulang bot dan scan QR.`).catch(() => {});
          return;
        }

        percobaan++;
        const jeda = Math.min(60_000, 3000 * percobaan);
        if (kode === 405) {
          console.warn(
            `WhatsApp menolak penautan (405). Mencoba lagi dalam ${Math.round(jeda / 1000)} detik. ` +
            "Bila terus berulang: pastikan WhatsApp di HP sudah versi terbaru dan belum mencapai batas 4 perangkat tertaut."
          );
        } else {
          console.warn(`WhatsApp terputus (kode ${kode ?? "?"}), menyambung ulang dalam ${Math.round(jeda / 1000)} detik...`);
        }
        setTimeout(() => sambung(), jeda);
      }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify" && type !== "append") return;
      for (const m of messages) {
        // Satu pesan per pengirim diproses berurutan supaya jawaban tidak tertukar.
        const jid = m?.key?.remoteJid || "x";
        const rantai = (tertunda.get(jid) ?? Promise.resolve()).then(() => prosesPesan(m)).catch((e) => console.error(e?.message ?? e));
        tertunda.set(jid, rantai);
        rantai.finally(() => { if (tertunda.get(jid) === rantai) tertunda.delete(jid); });
        await tidur(0);
      }
    });
  } catch (e) {
    console.error("Gagal menyiapkan WhatsApp gratis:", e.message);
    percobaan++;
    setTimeout(() => sambung(), Math.min(60_000, 5000 * percobaan));
  } finally {
    sedangMenyambung = false;
  }
}

export function startWhatsAppGratis() {
  if (process.env.WA_GRATIS !== "ya") {
    console.log(`${NAMA_WA} nonaktif (set WA_GRATIS=ya di .env untuk mengaktifkan).`);
    return;
  }
  console.log(`Menyiapkan ${NAMA_WA} (Baileys)...`);
  sambung().catch((e) => console.error(`${NAMA_WA} gagal start:`, e.message));
}

export async function stopWhatsAppGratis() {
  try {
    await sock?.end?.();
  } catch {
    // abaikan
  }
  sock = null;
}
