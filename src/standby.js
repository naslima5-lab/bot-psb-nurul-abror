// Mode STANDBY (laptop): tidak menjalankan WhatsApp/Telegram selama server
// utama (Hugging Face Spaces) sehat. Bila server utama mati, tugas diambil alih
// otomatis dari cadangan terakhir; begitu server utama hidup lagi, data
// dikirim balik lalu bot lokal berhenti.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const AKAR = join(dirname(fileURLToPath(import.meta.url)), "..");
const JEDA_CEK = 3 * 60e3; // periksa tiap 3 menit
const BATAS_GAGAL = 3; // 3 kali gagal berturut-turut => ambil alih
const JEDA_TARIK = 3; // tarik cadangan tiap 3 kali pemeriksaan (± 9 menit)
const TIMEOUT_MS = 15_000;

export function mulaiStandby({ alamat, nyalakanLokal, matikanLokal, onLog = console.log } = {}) {
  const basis = String(alamat || "").replace(/\/+$/, "");
  if (!basis) {
    onLog("MODE_SERVER=standby tetapi REMOTE_SYNC_URL kosong: bot berjalan normal di mesin ini.");
    return null;
  }

  const rahasia = process.env.SYNC_SECRET || process.env.TELEGRAM_BOT_TOKEN || "";
  const judul = (req) => ({ ...req, headers: { ...(req.headers || {}), "x-sync-secret": rahasia } });

  let gagal = 0;
  let lokalAktif = false;
  let putaran = 0;

  const panggil = async (jalur, opsi = {}) => {
    const res = await fetch(`${basis}${jalur}`, { ...judul(opsi), signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`${jalur} -> HTTP ${res.status}`);
    return res.json();
  };

  const simpanCadangan = (berkas) => {
    let n = 0;
    for (const [relatif, isiBase64] of Object.entries(berkas || {})) {
      if (typeof isiBase64 !== "string") continue;
      if (!relatif.startsWith("data/") && !relatif.startsWith("sesi-wa/")) continue;
      if (relatif.includes("..")) continue;
      const tujuan = join(AKAR, relatif);
      try {
        fs.mkdirSync(dirname(tujuan), { recursive: true });
        const sementara = `${tujuan}.tmp-${Date.now()}`;
        fs.writeFileSync(sementara, Buffer.from(isiBase64, "base64"));
        fs.renameSync(sementara, tujuan);
        n++;
      } catch (e) {
        console.error(`[standby] gagal menyimpan ${relatif}: ${e.message}`);
      }
    }
    return n;
  };

  const bacaLokal = () => {
    const daftar = ["data/kontak.json", "data/jadwal-terkirim.json", "sesi-wa/creds.json"];
    try {
      for (const nama of fs.readdirSync(join(AKAR, "sesi-wa"))) {
        if (nama.endsWith(".json") && !daftar.includes(`sesi-wa/${nama}`)) daftar.push(`sesi-wa/${nama}`);
      }
    } catch {
      // folder sesi belum ada
    }
    const berkas = {};
    for (const relatif of daftar) {
      try {
        berkas[relatif] = fs.readFileSync(join(AKAR, relatif)).toString("base64");
      } catch {
        // berkas belum ada: lewati
      }
    }
    return berkas;
  };

  const periksa = async () => {
    putaran++;
    try {
      const sehat = await panggil("/health");
      gagal = 0;

      if (lokalAktif) {
        // Server utama sudah sehat kembali: kirim data terbaru, lalu hentikan bot lokal.
        onLog("[standby] server utama sehat lagi, mengirim data lokal lalu berhenti.");
        try {
          const kirim = await fetch(`${basis}/sync/import`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-sync-secret": rahasia },
            body: JSON.stringify({ berkas: bacaLokal() }),
            signal: AbortSignal.timeout(60_000),
          });
          onLog(`[standby] kirim data ke server utama: HTTP ${kirim.status}`);
          if (kirim.ok) {
            await matikanLokal();
            lokalAktif = false;
            onLog("[standby] bot lokal dihentikan; server utama memegang tugas kembali. Aman untuk dimatikan.");
          }
        } catch (e) {
          onLog(`[standby] gagal mengirim data ke server utama: ${e.message} (dicoba lagi nanti)`);
        }
        return;
      }

      if (putaran % JEDA_TARIK === 0) {
        const cadangan = await panggil("/sync/export");
        const n = simpanCadangan(cadangan.berkas);
        onLog(`[standby] cadangan terbaru disimpan (${n} berkas) dari server utama.`);
      }
      if (putaran === 1) onLog(`[standby] server utama sehat (waConnected=${sehat.waConnected}); bot lokal menunggu.`);
    } catch (e) {
      gagal++;
      onLog(`[standby] server utama tidak terhubung (${gagal}/${BATAS_GAGAL}): ${e.message}`);
      if (gagal >= BATAS_GAGAL && !lokalAktif) {
        onLog("[standby] mengambil alih: menyalakan WhatsApp + Telegram di mesin ini.");
        try {
          await nyalakanLokal();
          lokalAktif = true;
          gagal = 0;
        } catch (err) {
          onLog(`[standby] gagal menyalakan bot lokal: ${err.message}`);
        }
      }
    }
  };

  onLog(`[standby] mode siaga aktif. Memantau ${basis} tiap 3 menit.`);
  setTimeout(periksa, 5_000);
  setInterval(periksa, JEDA_CEK);

  return { periksa, status: () => ({ lokalAktif, gagal, putaran }) };
}
