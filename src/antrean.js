// Antrian pengiriman pesan (queue) yang berjalan di latar belakang.
// Menggantikan batas keras 100/hari: semua pesan tetap terkirim sebagai antrian,
// dengan jeda 30 detik antar pesan dan istirahat 15 menit setiap 15 pesan.
// Progres disimpan di data/antrean-kirim.json (ikut terbackup ke HF) sehingga
// aman saat server restart — antrian dilanjutkan, bukan diulang.
import fs from "node:fs";
import { join } from "node:path";
import { DIR_DATA } from "./lokasi.js";

const FILE = join(DIR_DATA, "antrean-kirim.json");
const JEDA = 30_000;          // 30 detik antar pesan
const PER_BERGILIR = 15;      // tiap 15 pesan
const ISTIRAHAT = 15 * 60e3;  // istirahat 15 menit

const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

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

// Notifikasi ke admin (Telegram). Nama + nomor disertakan agar jelas.
async function notifAdmin(teks) {
  try {
    const { notifyAdmin } = await import("./telegram.js");
    await notifyAdmin(teks);
  } catch (e) {
    console.error("[antrian-notif]", e.message);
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
  };
}

// Daftar pesan gagal (nama, nomor, alasan) untuk diagnosis.
export function daftarGagal(limit = 100) {
  return baca()
    .filter((j) => (j.status === "gagal" || (j.status === "pending" && j.error)))
    .slice(-limit)
    .reverse()
    .map((j) => ({ nama: j.nama || "", id: j.id, error: j.error || "", status: j.status, waktu: j.dibuat }));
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

    const wa = await import("./whatsapp-gratis.js");
    const { kirimTelegram } = await import("./telegram.js");

    let hitung = 0;
    for (const j of pending) {
      let ok = false;
      let gagalMsg = "";
      let dihapus = false;
      let retry = false;
      const sock = wa.sock; // baca binding live tiap item
      try {
        if (j.channel === "grup") {
          if (!sock) { retry = true; gagalMsg = "sock null (belum tersambung)"; }
          else {
            await sock.sendPresenceUpdate("composing", j.id);
            await tidur(2000 + Math.random() * 3000);
            await sock.sendMessage(j.id, { text: j.pesan });
            ok = true;
          }
        } else if (j.channel === "whatsapp") {
          if (!sock) { retry = true; gagalMsg = "sock null (belum tersambung)"; }
          else {
            const norm = normNomor(j.id);
            // Cek nomor terdaftar hanya bila formatnya valid (hindari salah hapus).
            let aktif = true;
            if (norm.length >= 10) {
              try {
                const r = await sock.onWhatsApp(norm);
                const first = Array.isArray(r) ? r[0] : r;
                aktif = !!first?.exists;
              } catch { aktif = true; }
            }
            if (!aktif) {
              gagalMsg = "Nomor tidak aktif di WhatsApp";
              dihapus = false;
              // Jangan hapus — cukup tandai kontak sebagai tidak aktif.
              try { const db = await import("./db.js"); db.ubah(j.channel, j.id, { tidakAktif: true }); } catch {}
            } else {
              await sock.sendPresenceUpdate("composing", `${norm}@s.whatsapp.net`);
              await tidur(2000 + Math.random() * 3000);
              await wa.kirimWAGratis(norm, j.pesan);
              ok = true;
            }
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
        if (j.channel === "grup") {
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
      simpan(q);
      hitung++;
      if (hitung % PER_BERGILIR === 0) {
        console.log(`[antrian] istirahat 15 menit setelah ${hitung} pesan`);
        await tidur(ISTIRAHAT);
      } else {
        await tidur(JEDA);
      }
    }
    console.log(`[antrian] batch selesai: ${hitung} pesan diproses`);
  } catch (e) {
    console.error("[antrian] error:", e.message);
  } finally {
    sedangJalan = false;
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