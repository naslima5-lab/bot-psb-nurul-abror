// Antrian pengiriman pesan (queue) yang berjalan di latar belakang.
// Menggantikan batas keras 100/hari: semua pesan tetap terkirim sebagai antrian,
// dengan jeda 30 detik antar pesan dan istirahat 15 menit setiap 15 pesan.
// Progres disimpan di data/antrean-kirim.json (ikut terbackup ke HF) sehingga
// aman saat server restart — antrian dilanjutkan, bukan diulang.
import fs from "node:fs";
import { join } from "node:path";
import { DIR_DATA } from "./lokasi.js";

const FILE = join(DIR_DATA, "antrean-kirim.json");
const FILE_STAT = join(DIR_DATA, "stat-kirim.json");

// ===== Pengaturan jadwal aman (anti-ban) =====
const JAM_MULAI = Number(process.env.JAM_KIRIM_MULAI || 7);      // jam mulai (WIB)
const JAM_SELESAI = Number(process.env.JAM_KIRIM_SELESAI || 21); // jam berhenti (WIB)
const MAKS_HARIAN = Number(process.env.MAKS_KIRIM_HARIAN || 80); // batas pesan/hari
const JEDA_MIN = Number(process.env.JEDA_MIN_MS || 45_000);      // jeda min antar pesan
const JEDA_MAX = Number(process.env.JEDA_MAX_MS || 90_000);      // jeda max antar pesan
const PER_BERGILIR = 15;      // tiap 15 pesan
const ISTIRAHAT = 15 * 60e3;  // istirahat 15 menit
const JEDA = JEDA_MIN;        // interval fallback

const tidur = (ms) => new Promise((r) => setTimeout(r, ms));
const jedaAcak = () => JEDA_MIN + Math.floor(Math.random() * Math.max(1, JEDA_MAX - JEDA_MIN));

// Waktu WIB (UTC+7) -> { jam, tanggal (YYYY-MM-DD) }.
function waktuWIB() {
  const w = new Date(Date.now() + 7 * 3600e3);
  return { jam: w.getUTCHours(), tanggal: w.toISOString().slice(0, 10) };
}

// Counter kumulatif total pesan terkirim (permanen, tak ikut dibatalkan).
function bacaStat() {
  try { return JSON.parse(fs.readFileSync(FILE_STAT, "utf8")); } catch { return { terkirim: 0, tanggal: "", hariIni: 0 }; }
}
function simpanStat(s) {
  fs.mkdirSync(DIR_DATA, { recursive: true });
  fs.writeFileSync(FILE_STAT, JSON.stringify(s, null, 2));
}
function tambahStat(n = 1) {
  const s = bacaStat();
  const { tanggal } = waktuWIB();
  if (s.tanggal !== tanggal) { s.tanggal = tanggal; s.hariIni = 0; }
  s.terkirim = (s.terkirim || 0) + n;
  s.hariIni = (s.hariIni || 0) + n;
  simpanStat(s);
}

// Apakah boleh mengirim sekarang (jam & batas harian)?
function bolehKirim() {
  const { jam, tanggal } = waktuWIB();
  if (jam < JAM_MULAI || jam >= JAM_SELESAI) return false;
  const s = bacaStat();
  if (s.tanggal !== tanggal) { s.tanggal = tanggal; s.hariIni = 0; simpanStat(s); }
  if ((s.hariIni || 0) >= MAKS_HARIAN) return false;
  return true;
}

// Normalisasi nomor ke format internasional (0812.. / 812.. -> 628..).
function normNomor(id) {
  let d = String(id || "").replace(/\D/g, "");
  if (d.startsWith("0")) d = "62" + d.slice(1);
  else if (d.startsWith("8")) d = "62" + d;
  return d;
}

// Error koneksi sementara -> jangan tandai gagal, biarkan pending (retry otomatis).
function isConnErr(m) {
  return /belum tersambung|connection|timed out|timeout|closed|econnreset|socket|stream|reconnect/i.test(m || "");
}

// Notifikasi ke admin: Telegram + WhatsApp admin. Nama + nomor disertakan.
async function notifAdmin(teks) {
  try {
    const { notifyAdmin } = await import("./telegram.js");
    await notifyAdmin(teks);
  } catch (e) {
    console.error("[antrian-notif-tg]", e.message);
  }
  try {
    const { kirimWAGratis } = await import("./whatsapp-gratis.js");
    const waAdmin = process.env.NOTIF_WA_ADMIN || "62819619191";
    await kirimWAGratis(waAdmin, teks.replace(/\*/g, ""));
  } catch (e) {
    console.error("[antrian-notif-wa]", e.message);
  }
}

function baca() {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return []; }
}
function simpan(q) {
  fs.mkdirSync(DIR_DATA, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(q, null, 2));
}

// Tambahkan banyak pekerjaan ke antrian. item: { channel, id, nama, pesan, grup? }
export function tambahAntrean(items) {
  const q = baca();
  let ditambah = 0;
  for (const it of (items || [])) {
    if (!it || !it.id || !it.pesan) continue;
    q.push({
      key: `${it.channel || "whatsapp"}:${it.id}`,
      channel: it.channel || "whatsapp",
      id: String(it.id),
      nama: it.nama || "",
      pesan: it.pesan,
      status: "pending",
      dibuat: Date.now(),
      dikirim: 0,
      error: "",
    });
    ditambah++;
  }
  if (ditambah) simpan(q);
  return ditambah;
}

export function statusAntrean() {
  const q = baca();
  return {
    pending: q.filter((j) => j.status === "pending").length,
    selesai: q.filter((j) => j.status === "selesai").length,
    gagal: q.filter((j) => j.status === "gagal").length,
    total: q.length,
    terkirim: bacaStat().terkirim || 0,
  };
}

// Flag agar worker yang sedang berjalan tidak menimpa pembatalan.
let dibatalkanFlag = false;

// Batalkan semua pesan yang belum terkirim (pending).
export function batalkanPending() {
  dibatalkanFlag = true;
  const q = baca();
  const sisa = [];
  let dibatalkan = 0;
  for (const j of q) {
    if (j.status === "pending") { dibatalkan++; continue; }
    sisa.push(j);
  }
  simpan(sisa);
  return dibatalkan;
}

// Daftar pesan gagal (nama, nomor, alasan) untuk diagnosis.
export function daftarGagal(limit = 100) {
  return baca()
    .filter((j) => (j.status === "gagal" || (j.status === "pending" && j.error)))
    .slice(-limit)
    .reverse()
    .map((j) => ({ nama: j.nama || "", id: j.id, error: j.error || "", status: j.status, waktu: j.dibuat }));
}

// Daftar pesan terkirim yang bisa ditarik (recall).
export function daftarTerkirim(limit = 200) {
  const out = [];
  baca().forEach((j, idx) => {
    if (j.status !== "selesai" || j.tarik) return;
    if (j.channel !== "whatsapp" && j.channel !== "grup") return;
    let key = j.sentKey;
    if (!key && Array.isArray(j.sentKeys) && j.sentKeys.length) key = j.sentKeys[j.sentKeys.length - 1];
    if (!key) return;
    out.push({ idx, nama: j.nama || "", jid: j.id, channel: j.channel });
  });
  return out.slice(-limit).reverse();
}

// Antrekan tarik pesan untuk beberapa item terkirim (bertahap via antrian).
export function tambahTarik(indices) {
  const q = baca();
  let ditambah = 0;
  const maaf = "🙏 Maaf, pesan sebelumnya salah kirim. Mohon diabaikan ya. Terima kasih atas pengertiannya.";
  for (const idx of (indices || [])) {
    const j = q[idx];
    if (!j || j.status !== "selesai" || j.tarik) continue;
    let key = j.sentKey;
    if (!key && Array.isArray(j.sentKeys) && j.sentKeys.length) key = j.sentKeys[j.sentKeys.length - 1];
    if (!key) continue;
    q.push({
      key: `tarik:${idx}`, channel: "tarik", id: j.id, nama: j.nama || "",
      pesan: maaf, status: "pending", dibuat: Date.now(), dikirim: 0, error: "", jkey: key,
    });
    j.tarik = true;
    ditambah++;
  }
  if (ditambah) simpan(q);
  return ditambah;
}

// Pulihkan kontak yang terlanjur dihapus: baca antrian, kembalikan yang belum ada di db.
export async function pulihkanTerhapus() {
  const db = await import("./db.js");
  const q = baca();
  const seen = new Set();
  let dipulihkan = 0;
  for (const j of q) {
    if (j.channel !== "whatsapp" || !j.id || seen.has(j.id)) continue;
    seen.add(j.id);
    if (db.kontakAda("whatsapp", j.id)) continue;
    if (db.kembalikanKontak("whatsapp", j.id, j.nama || "")) dipulihkan++;
  }
  return dipulihkan;
}

let sedangJalan = false;
export async function prosesAntrean() {
  if (sedangJalan) return;
  sedangJalan = true;
  try {
    const q = baca();
    // Pulihkan otomatis: gagal akibat koneksi sesaat -> kembalikan ke pending.
    for (const j of q) if (j.status === "gagal" && isConnErr(j.error)) { j.status = "pending"; j.error = ""; }
    const pending = q.filter((j) => j.status === "pending");
    if (!pending.length) return;
    if (!bolehKirim()) {
      const { jam } = waktuWIB();
      const s = bacaStat();
      console.log(`[antrian] jeda jadwal aman (jam ${jam} WIB, hari ini ${s.hariIni || 0}/${MAKS_HARIAN}) — menunggu...`);
      return;
    }

    const wa = await import("./whatsapp-gratis.js");
    const { kirimTelegram } = await import("./telegram.js");

    let hitung = 0;
    for (const j of pending) {
      if (dibatalkanFlag) break;
      let ok = false;
      let gagalMsg = "";
      let dihapus = false;
      let retry = false;
      let sentKey = null;
      let sentKeys = null;
      try {
        if (j.channel === "tarik") {
          // Tarik pesan untuk semua, lalu kirim ucapan maaf (jika ada).
          await wa.tarikPesan(j.id, j.jkey);
          if (j.pesan) await wa.kirimWAGratis(j.id, j.pesan);
          ok = true;
        } else if (j.channel === "grup") {
          await tidur(2000 + Math.random() * 3000);
          sentKey = await wa.kirimWAGrup(j.id, j.pesan);
          ok = true;
        } else if (j.channel === "whatsapp") {
          const norm = normNomor(j.id);
          // Cek nomor terdaftar hanya bila formatnya valid (hindari salah hapus).
          let aktif = true;
          if (norm.length >= 10) {
            try { aktif = await wa.cekNomorAktif(norm); } catch (e) { if (isConnErr(e.message)) throw e; aktif = true; }
          }
          if (!aktif) {
            gagalMsg = "Nomor tidak aktif di WhatsApp";
            dihapus = false;
            // Jangan hapus — cukup tandai kontak sebagai tidak aktif.
            try { const db = await import("./db.js"); db.ubah(j.channel, j.id, { tidakAktif: true }); } catch {}
          } else {
            await tidur(2000 + Math.random() * 3000);
            sentKeys = await wa.kirimWAGratis(norm, j.pesan);
            ok = true;
          }
        } else {
          await kirimTelegram(j.id, j.pesan);
          ok = true;
        }
      } catch (e) {
        gagalMsg = e.message || "Gagal mengirim";
        if (isConnErr(gagalMsg)) retry = true;
      }

      if (ok) {
        j.status = "selesai";
        j.dikirim = Date.now();
        j.error = "";
        if (sentKey) j.sentKey = sentKey;
        if (sentKeys) j.sentKeys = sentKeys;
        if (j.channel !== "tarik") tambahStat(1);
        if (j.channel === "tarik") {
          await notifAdmin(`↩️ *Pesan Ditarik*\nNama: ${j.nama || "-"}\nNomor: ${j.id}\nUcapan maaf telah dikirim.`);
        } else if (j.channel === "grup") {
          await notifAdmin(`✅ *Terkirim ke Grup (✓✓)*\nGrup: ${j.nama || j.id}`);
        } else if (j.channel === "whatsapp") {
          await notifAdmin(`✅ *Terkirim (✓✓)*\nNama: ${j.nama || "-"}\nNomor: ${j.id}`);
        } else {
          await notifAdmin(`✅ *Terkirim (Telegram)*\nNama: ${j.nama || "-"}\nID: ${j.id}`);
        }
      } else if (retry) {
        // Koneksi sesaat terputus -> biarkan pending, coba lagi otomatis.
        j.status = "pending";
        j.error = gagalMsg;
      } else {
        j.status = "gagal";
        j.error = gagalMsg;
        if (gagalMsg === "Nomor tidak aktif di WhatsApp") {
          await notifAdmin(`⚠️ *Nomor Tidak Aktif — Ditandai*\nNama: ${j.nama || "-"}\nNomor: ${j.id}\nInfo: tidak terdaftar di WhatsApp. Kontak TIDAK dihapus, hanya ditandai.`);
        } else if (dihapus) {
          try { const db = await import("./db.js"); db.hapusKontak(j.channel, j.id); } catch {}
          await notifAdmin(`❌ *Nomor Tidak Aktif — Dihapus dari Daftar*\nNama: ${j.nama || "-"}\nNomor: ${j.id}\nInfo: tidak terdaftar di WhatsApp, otomatis dihapus.`);
        } else {
          await notifAdmin(`❌ *Gagal Kirim*\nNama: ${j.nama || "-"}\nTujuan: ${j.id}\nError: ${gagalMsg}`);
        }
      }
      if (!dibatalkanFlag) simpan(q);
      hitung++;
      if (dibatalkanFlag) break;
      if (hitung % PER_BERGILIR === 0) {
        console.log(`[antrian] istirahat 15 menit setelah ${hitung} pesan`);
        await tidur(ISTIRAHAT);
      } else {
        await tidur(jedaAcak());
      }
      if (!bolehKirim()) { console.log("[antrian] puncak jadwal aman tercapai — lanjut nanti."); break; }
    }
    console.log(`[antrian] batch selesai: ${hitung} pesan diproses`);
  } catch (e) {
    console.error("[antrian] error:", e.message);
  } finally {
    sedangJalan = false;
    dibatalkanFlag = false;
  }
}

let timer = null;
export function mulaiAntrean() {
  if (timer) return;
  timer = setInterval(() => {
    prosesAntrean().catch((e) => console.error("[antrian-interval]", e.message));
  }, JEDA);
  if (timer.unref) timer.unref();
  console.log("Antrian pengiriman aktif (jeda 30 dtk, istirahat 15 menit tiap 15 pesan).");
}
export function stopAntrean() {
  if (timer) clearInterval(timer);
  timer = null;
}