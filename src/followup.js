// Penjadwal: (1) follow-up mingguan maks 1x per kontak, (2) broadcast terjadwal (link kegiatan/Instagram)
import fs from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as db from "./db.js";
import { buatFollowup } from "./ai.js";
import { kirimTelegram } from "./telegram.js";
import { kirimWA } from "./whatsapp.js";
import { DIR_DATA } from "./lokasi.js";

const HARI = 24 * 3600e3;
const MAKS_PER_MINGGU = 1;        // satu pesan halus per kontak setiap minggu
const JEDA_MIN = 7 * HARI;        // jarak minimal 7 hari sejak follow-up terakhir
const MAKS_TANPA_BALASAN = 3;     // berhenti bila 3 pesan beruntun tak dibalas
const JAM_MULAI = 8, JAM_SELESAI = 20; // hanya kirim pukul 08.00-20.00 WIB
const MAKS_PER_PUTARAN = 40;
// Jeda acak antar kontak 15-45 detik, supaya tidak terlihat seperti pesan massal.
const jedaAcak = () => 15_000 + Math.random() * 30_000;

const tidur = (ms) => new Promise((r) => setTimeout(r, ms));
const jamWIB = () =>
  Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Jakarta" }).format(new Date()));

const FILE_TERKIRIM = pathToFileURL(join(DIR_DATA, "jadwal-terkirim.json"));
const bacaTerkirim = () => { try { return JSON.parse(fs.readFileSync(FILE_TERKIRIM, "utf8")); } catch { return {}; } };
const simpanTerkirim = (o) => { fs.mkdirSync(DIR_DATA, { recursive: true }); fs.writeFileSync(FILE_TERKIRIM, JSON.stringify(o, null, 2)); };

function bacaKampanye() {
  try { return JSON.parse(fs.readFileSync(new URL("../kampanye.json", import.meta.url), "utf8")); }
  catch (e) { console.error("kampanye.json bermasalah:", e.message); return { topik: [], jadwal: [] }; }
}

const layak = (c) => c.izin && !c.berhenti;

async function kirim(c, isi) {
  try {
    if (c.channel === "telegram") await kirimTelegram(c.id, isi);
    else await kirimWA(c.id, isi, { nama: c.nama, terakhirMasuk: c.terakhirMasuk });
    return true;
  } catch (e) {
    console.error(`Gagal kirim ke ${c.channel}:${c.id} -`, e.message);
    if (/403|blocked|forbidden/i.test(e.message)) db.ubah(c.channel, c.id, { berhenti: true });
    return false;
  }
}

async function kirimJadwal(k) {
  const terkirim = bacaTerkirim();
  for (const item of k.jadwal ?? []) {
    if (!item.aktif || terkirim[item.id]) continue;
    const waktu = Date.parse(item.waktu);
    if (Number.isNaN(waktu) || Date.now() < waktu) continue;
    if (Date.now() - waktu > 2 * HARI) { terkirim[item.id] = "kedaluwarsa"; simpanTerkirim(terkirim); continue; }

    const isi = [item.teks, item.link].filter(Boolean).join("\n");
    let n = 0;
    for (const c of db.semua().filter(layak)) {
      if (await kirim(c, isi)) {
        const now = Date.now();
        db.ubah(c.channel, c.id, { riwayatKirim: [...(c.riwayatKirim ?? []).filter((t) => now - t < 7 * HARI), now], tanpaBalasan: (c.tanpaBalasan ?? 0) + 1 });
        n++;
      }
      await tidur(1500);
    }
    terkirim[item.id] = new Date().toISOString();
    simpanTerkirim(terkirim);
    console.log(`Broadcast "${item.id}" terkirim ke ${n} kontak.`);
  }
}

async function kirimMingguan(k) {
  const topik = k.topik ?? [];
  if (!topik.length) return;
  const now = Date.now();
  let hitung = 0;
  for (const c of db.semua().filter(layak)) {
    if (hitung >= MAKS_PER_PUTARAN) break;
    const riwayat = (c.riwayatKirim ?? []).filter((t) => now - t < 7 * HARI);
    if (riwayat.length >= MAKS_PER_MINGGU) continue;
    if (now - (c.terakhirFollowup ?? 0) < JEDA_MIN) continue;
    if (c.terakhirMasuk && now - c.terakhirMasuk < HARI) continue; // baru saja mengobrol
    if ((c.tanpaBalasan ?? 0) >= MAKS_TANPA_BALASAN) continue;

    const t = topik[(c.jumlahFollowup ?? 0) % topik.length];
    try {
      const isi = await buatFollowup(c, t);
      db.ubah(c.channel, c.id, { terakhirFollowup: now });
      if (await kirim(c, isi)) {
        db.ubah(c.channel, c.id, {
          riwayatKirim: [...riwayat, now],
          jumlahFollowup: (c.jumlahFollowup ?? 0) + 1,
          tanpaBalasan: (c.tanpaBalasan ?? 0) + 1,
        });
        hitung++;
      }
    } catch (e) {
      console.error("Follow-up gagal:", e.message);
    }
    await tidur(jedaAcak());
  }
  if (hitung) console.log(`Follow-up terkirim: ${hitung}`);
}

let sedangJalan = false;
async function putaran() {
  if (process.env.FOLLOWUP_AKTIF !== "ya" || sedangJalan) return;
  const j = jamWIB();
  if (j < JAM_MULAI || j >= JAM_SELESAI) return;
  sedangJalan = true;
  try {
    const k = bacaKampanye();
    await kirimJadwal(k);
    await kirimMingguan(k);
  } catch (e) {
    console.error("Penjadwal error:", e);
  } finally {
    sedangJalan = false;
  }
}

let timerCek = null;
let timerAwal = null;
let sudahMulai = false;

export function mulaiFollowup() {
  if (sudahMulai) return;
  sudahMulai = true;
  const n = db.imporCsv();
  if (n) console.log(`${n} kontak berizin diimpor dari kontak-import.csv`);
  if (process.env.FOLLOWUP_AKTIF !== "ya") {
    console.log("Follow-up otomatis NONAKTIF (set FOLLOWUP_AKTIF=ya di .env untuk mengaktifkan).");
    return;
  }
  timerAwal = setTimeout(putaran, 30e3);
  timerCek = setInterval(putaran, 30 * 60e3);
  console.log("Follow-up otomatis aktif (dicek tiap 30 menit, jam kirim 08.00-20.00 WIB).");
}

// Dipakai mode standby: penjadwal dihentikan saat bot lokal tidak bertugas,
// supaya tidak ada pesan ganda bersama server utama.
export function stopFollowup() {
  clearTimeout(timerAwal);
  clearInterval(timerCek);
  timerAwal = null;
  timerCek = null;
  sudahMulai = false;
}
