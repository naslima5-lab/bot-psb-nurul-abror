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

let sedangJalan = false;
export async function prosesAntrean() {
  if (sedangJalan) return;
  sedangJalan = true;
  try {
    const q = baca();
    const pending = q.filter((j) => j.status === "pending");
    if (!pending.length) return;

    const { kirimWAGratis, sock } = await import("./whatsapp-gratis.js");
    const { kirimTelegram } = await import("./telegram.js");

    let hitung = 0;
    for (const j of pending) {
      try {
        if (j.channel === "grup") {
          if (!sock) throw new Error("WhatsApp belum tersambung");
          await sock.sendPresenceUpdate("composing", j.id);
          await tidur(2000 + Math.random() * 3000);
          await sock.sendMessage(j.id, { text: j.pesan });
        } else if (j.channel === "whatsapp") {
          if (sock) { await sock.sendPresenceUpdate("composing", `${j.id}@s.whatsapp.net`); await tidur(2000 + Math.random() * 3000); }
          await kirimWAGratis(j.id, j.pesan);
        } else {
          await kirimTelegram(j.id, j.pesan);
        }
        j.status = "selesai";
        j.dikirim = Date.now();
      } catch (e) {
        j.status = "gagal";
        j.error = e.message;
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