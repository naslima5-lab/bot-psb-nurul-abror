// Server HTTP kecil: halaman QR untuk Hugging Face Spaces (port 7860),
// endpoint kesehatan, dan endpoint sinkronisasi cadangan dua arah.
import express from "express";
import QRCode from "qrcode";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { DIR_DATA, DIR_SESI } from "./lokasi.js";

const AKAR = join(dirname(fileURLToPath(import.meta.url)), "..");

// Kunci sinkronisasi memakai awalan "data/..." dan "sesi-wa/..." supaya tetap
// sama walau foldernya dipindah (mis. ke /data pada penyimpanan permanen).
function keJalur(relatif) {
  if (relatif.startsWith("data/")) return join(DIR_DATA, relatif.slice("data/".length));
  if (relatif.startsWith("sesi-wa/")) return join(DIR_SESI, relatif.slice("sesi-wa/".length));
  return null;
}

const BERKAS_CADANGAN = ["data/kontak.json", "data/jadwal-terkirim.json", "sesi-wa/creds.json"];

// Folder sesi ikut dicadangkan supaya perangkat tertaut bisa dipulihkan di server lain.
function daftarBerkasSesi() {
  const hasil = [];
  try {
    for (const nama of fs.readdirSync(DIR_SESI)) {
      if (!nama.endsWith(".json")) continue;
      hasil.push(`sesi-wa/${nama}`);
    }
  } catch {
    // folder belum ada: wajar bila WhatsApp belum pernah ditautkan
  }
  return hasil;
}

function bacaBerkas(relatif) {
  try {
    const jalur = keJalur(relatif);
    return jalur ? fs.readFileSync(jalur, "base64") : null;
  } catch {
    return null;
  }
}

const halaman = (judul, isi) => `<!doctype html>
<html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${judul}</title>
<style>
 body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b2b26;color:#eaf7f2;
      margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
 .kartu{background:#0f3a33;border:1px solid #1f6b5c;border-radius:20px;padding:28px 26px;max-width:520px;
        width:100%;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.35)}
 h1{font-size:19px;margin:0 0 6px} p{font-size:14px;line-height:1.6;color:#bfe3d8;margin:8px 0}
 img{width:100%;max-width:360px;image-rendering:pixelated;background:#fff;border-radius:12px;padding:10px}
 .ok{display:inline-block;background:#14b87a;color:#04241c;font-weight:700;border-radius:999px;padding:8px 18px;font-size:14px}
 .tunggu{display:inline-block;background:#ffcf5c;color:#3a2a00;font-weight:700;border-radius:999px;padding:8px 16px;font-size:13px}
 code{background:#08221d;padding:2px 6px;border-radius:6px;font-size:12px}
</style></head>
<body><div class="kartu">${isi}</div></body></html>`;

export function mulaiServer({ siapKirim, gambarQrTerkini, mode = "primary" }) {
  const app = express();
  app.use(express.json({ limit: "30mb" }));

  const rahasia = () => process.env.SYNC_SECRET || process.env.TELEGRAM_BOT_TOKEN || "";

  // Halaman utama: QR besar (auto refresh 5 detik) atau status tersambung.
  app.get("/", async (req, res) => {
    try {
      const qr = await gambarQrTerkini();
      if (siapKirim()) {
        return res.type("html").send(
          halaman(
            "WhatsApp tersambung",
            `<h1>WhatsApp sudah tersambung ✅</h1>
             <p class="ok">Terhubung</p>
             <p>Layanan PSB sudah siap menerima pesan. Halaman ini boleh ditutup.</p>
             <p><small>Mode server: <code>${mode}</code></small></p>`
          )
        );
      }
      if (!qr) {
        return res.type("html").send(
          halaman(
            "Menunggu QR",
            `<h1>Menunggu QR WhatsApp</h1>
             <p class="tunggu">QR belum tersedia</p>
             <p>Halaman ini menyegarkan diri sendiri setiap 5 detik. Pastikan <code>WA_GRATIS=ya</code>.</p>`
          )
        );
      }
      const dataUrl = await QRCode.toDataURL(qr, { width: 700, margin: 2, errorCorrectionLevel: "M" });
      return res.type("html").send(
        halaman(
          "Tautkan WhatsApp PSB",
          `<h1>Tautkan WhatsApp Pondok Pesantren Nurul Abror</h1>
           <img src="${dataUrl}" alt="QR WhatsApp">
           <p>Buka WhatsApp 08170171071 &gt; <b>Perangkat Tertaut</b> &gt; <b>Tautkan Perangkat</b> &gt; pindai QR di atas.</p>
           <p><small>QR berganti sekitar 20-60 detik sekali; halaman ini otomatis menyegarkan diri.</small></p>
           <script>setTimeout(function(){ location.reload(); }, 5000);</script>`
        )
      );
    } catch (e) {
      res.status(500).type("html").send(halaman("Gagal", `<h1>Gagal menyiapkan halaman</h1><p>${e.message}</p>`));
    }
  });

  app.get("/qr.png", async (_req, res) => {
    try {
      const qr = await gambarQrTerkini();
      if (!qr) return res.status(404).json({ status: "belum-ada" });
      res.type("png").send(qr);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      waConnected: Boolean(siapKirim()),
      mode,
      uptime: Math.round(process.uptime()),
      waktu: new Date().toISOString(),
    });
  });

  // Ekspor cadangan: kontak, jadwal follow-up, dan sesi WhatsApp.
  app.get("/sync/export", (req, res) => {
    if (!rahasia() || req.get("x-sync-secret") !== rahasia()) {
      return res.status(401).json({ error: "tidak berwenang" });
    }
    const daftar = [...BERKAS_CADANGAN, ...daftarBerkasSesi()];
    const berkas = {};
    for (const relatif of daftar) {
      const isi = bacaBerkas(relatif);
      if (isi !== null) berkas[relatif] = isi;
    }
    res.json({ waktu: new Date().toISOString(), mode, jumlahBerkas: Object.keys(berkas).length, berkas });
  });

  // Impor cadangan dari server lain (dipakai saat mau menyerahkan tugas / memulihkan).
  app.post("/sync/import", (req, res) => {
    if (!rahasia() || req.get("x-sync-secret") !== rahasia()) {
      return res.status(401).json({ error: "tidak berwenang" });
    }
    const berkas = req.body?.berkas;
    if (!berkas || typeof berkas !== "object") return res.status(400).json({ error: "isi berkas kosong" });

    const ditulis = [];
    const dilewati = [];
    for (const [relatif, isiBase64] of Object.entries(berkas)) {
      if (typeof isiBase64 !== "string") continue;
      if (!relatif.startsWith("data/") && !relatif.startsWith("sesi-wa/")) continue;
      if (relatif.includes("..")) continue;
      // Jangan menimpa berkas sesi saat WhatsApp sedang tersambung: bisa merusak tautan.
      if (relatif.startsWith("sesi-wa/") && siapKirim()) {
        dilewati.push(relatif);
        continue;
      }
      const tujuan = keJalur(relatif);
      if (!tujuan) continue;
      try {
        fs.mkdirSync(dirname(tujuan), { recursive: true });
        // Tulis lewat berkas sementara supaya data lama tidak rusak bila proses terhenti.
        const sementara = `${tujuan}.tmp-${Date.now()}`;
        fs.writeFileSync(sementara, Buffer.from(isiBase64, "base64"));
        fs.renameSync(sementara, tujuan);
        ditulis.push(relatif);
      } catch (e) {
        console.error(`[sync] gagal menulis ${relatif}: ${e.message}`);
      }
    }
    res.json({ status: "ok", ditulis, jumlah: ditulis.length, dilewati: dilewati.length });
  });

  const port = Number(process.env.PORT || 7860);
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`Server web (halaman QR) berjalan di port ${port}`);
  });
  return server;
}
