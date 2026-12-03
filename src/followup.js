// Penjadwal: (1) follow-up mingguan maks 1x per kontak, (2) broadcast terjadwal (link kegiatan/Instagram)
// (3) Auto-Reminder Jadwal Mengajar: 30 menit sebelum + rekap pagi 06:30 WIB
// (4) Tagihan & Pengumuman Wali Santri
// (5) Pengiriman Terjadwal ke Kontak & Grup WA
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
const menitWIB = () =>
  Number(new Intl.DateTimeFormat("en-GB", { minute: "numeric", timeZone: "Asia/Jakarta" }).format(new Date()));
const hariWIB = () =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "Asia/Jakarta" }).format(new Date()).toLowerCase();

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

// ============== JADWAL MENGAJAR AUTO-REMINDER ==============

const HARI_MAP = {
  "senin": "monday", "selasa": "tuesday", "rabu": "wednesday",
  "kamis": "thursday", "jumat": "friday", "sabtu": "saturday", "minggu": "sunday"
};

function parseJam(jamStr) {
  // "07:30" atau "7:30" -> { jam: 7, menit: 30 }
  const [h, m] = jamStr.split(":").map(Number);
  return { jam: h || 0, menit: m || 0 };
}

async function cekDanKirimReminderJadwal() {
  try {
    const jadwalList = db.jadwalSemua().filter(j => j.aktif);
    if (!jadwalList.length) return;
    
    const hariIni = hariWIB();
    const jamSekarang = jamWIB();
    const menitSekarang = menitWIB();
    const totalMenitSekarang = jamSekarang * 60 + menitSekarang;
    
    for (const j of jadwalList) {
      const hariJadwal = (j.hari || "").toLowerCase().trim();
      if (HARI_MAP[hariJadwal] !== hariIni) continue;
      
      const { jam, menit } = parseJam(j.jam || "00:00");
      const totalMenitJadwal = jam * 60 + menit;
      const selisihMenit = totalMenitJadwal - totalMenitSekarang;
      
      // Reminder 30 menit sebelum
      if (selisihMenit === 30) {
        const guruKontak = db.filterKontak({ kode: "GURU", izin: true, berhenti: false });
        const targetGuru = guruKontak.find(g => g.nama?.toLowerCase().includes((j.namaGuru || "").toLowerCase()));
        
        const pesan = `⏰ *Pengingat Jadwal Mengajar*\n\n` +
          `Hari: ${j.hari}\n` +
          `Jam: ${j.jam}\n` +
          `Mata Pelajaran/Kitab: ${j.mataPelajaran || "-"}\n` +
          `Kelas: ${j.kelas || "-"}\n` +
          `Guru: ${j.namaGuru || "-"}\n\n` +
          `Sisa waktu: 30 menit lagi. Silakan persiapkan diri. 🤲`;
        
        if (targetGuru) {
          await kirim(targetGuru, pesan);
          console.log(`[reminder] Dikirim ke guru ${targetGuru.nama} untuk jadwal ${j.mataPelajaran}`);
        }
        
        // Kirim juga ke channel admin jika perlu
        const { notifyAdmin } = await import("./telegram.js");
        await notifyAdmin(`📢 Reminder 30 menit: ${j.mataPelajaran} - ${j.kelas} (${j.namaGuru})`).catch(() => {});
      }
      
      // Rekap pagi 06:30 WIB - hanya sekali per hari
      if (jamSekarang === 6 && menitSekarang === 30) {
        const jadwalHariIni = jadwalList.filter(j2 => (j2.hari || "").toLowerCase().trim() === hariJadwal);
        if (jadwalHariIni.length > 0) {
          let rekap = `📋 *Rekap Jadwal Mengajar Hari Ini (${hariJadwal.charAt(0).toUpperCase() + hariJadwal.slice(1)})*\n\n`;
          jadwalHariIni.forEach((jd, idx) => {
            rekap += `${idx + 1}. ${jd.jam} | ${jd.mataPelajaran || "-"} | ${jd.kelas || "-"} | ${jd.namaGuru || "-"}\n`;
          });
          rekap += `\nSemoga hari mengajarnya lancar dan berkah! 🤲`;
          
          const guruKontak = db.filterKontak({ kode: "GURU", izin: true, berhenti: false });
          for (const g of guruKontak) {
            await kirim(g, rekap);
            await tidur(1000);
          }
          
          const { notifyAdmin } = await import("./telegram.js");
          await notifyAdmin(`📋 Rekap pagi jadwal mengajar terkirim ke ${guruKontak.length} guru`).catch(() => {});
        }
      }
    }
  } catch (e) {
    console.error("[jadwal-reminder] Error:", e.message);
  }
}

// ============== TAGIHAN & PENGUMUMAN ==============

async function kirimTagihanOtomatis() {
  try {
    const tagihanList = db.tagihanSemua().filter(t => t.aktif && t.otomatis);
    if (!tagihanList.length) return;
    
    const hariIni = new Date().getDate(); // 1-31
    
    for (const t of tagihanList) {
      // Cek apakah hari ini sesuai jadwal (misal setiap tanggal 1, atau mingguan, dll)
      const kirim = t.jadwal === "harian" || 
        (t.jadwal === "mingguan" && new Date().getDay() === (t.hariMinggu || 0)) ||
        (t.jadwal === "bulanan" && hariIni === (t.tanggalBulan || 1));
      
      if (!kirim) continue;
      
      const targets = db.filterKontak({ kode: t.targetKode || "WALI_SANTRI", izin: true, berhenti: false });
      let sent = 0;
      
      for (const c of targets) {
        try {
          let pesan = t.isi.replace(/{nama}/g, c.nama || "Bapak/Ibu");
          pesan = pesan.replace(/{keterangan}/g, c.keterangan || t.keteranganDefault || "");
          
          await kirim(c, pesan);
          sent++;
          await tidur(25000 + Math.random() * 30000); // 25-55 detik
          if (sent % 15 === 0) await tidur(12 * 60 * 1000); // 12 menit
          if (sent >= 100) break; // batas 100/hari
        } catch (e) {
          console.error(`[tagihan] Gagal kirim ke ${c.nama}:`, e.message);
        }
      }
      
      console.log(`[tagihan] "${t.judul}" terkirim ke ${sent} wali santri`);
    }
  } catch (e) {
    console.error("[tagihan] Error:", e.message);
  }
}

// ============== KIRIM TERJADWAL (KONTAK & GRUP) ==============

async function eksekusiKirimTerjadwal() {
  try {
    const kirimList = db.kirimTerjadwalSemua().filter(k => k.aktif);
    if (!kirimList.length) return;
    
    const now = new Date();
    // Waktu dinding WIB (waktu disimpan dalam format WIB oleh admin)
    const nowWib = new Date(now.getTime() + 7 * 3600e3);
    const nowHM = nowWib.toISOString().slice(11, 16); // "HH:MM"
    const nowDate = nowWib.toISOString().slice(0, 10); // "YYYY-MM-DD"
    const nowDay = nowWib.getUTCDay(); // 0=Minggu..6=Sabtu
    
    for (const k of kirimList) {
      if (!k.waktu) continue;
      const jamKirim = k.waktu.slice(11, 16); // "HH:MM"
      if (jamKirim !== nowHM) continue;
      
      const ulangan = k.ulangan || "sekali";
      // Cocokkan ulangan
      if (ulangan === "mingguan" && nowDay !== (k.hariMinggu ?? 0)) continue;
      if (ulangan === "sekali" && k.waktu.slice(0, 10) !== nowDate) continue;
      
      // Cek sudah dikirim hari ini (untuk berulang) / sudah pernah (sekali)
      if (k.terakhirKirim?.startsWith(nowDate)) continue;
      if (ulangan === "sekali" && k.terakhirKirim) continue;
      
      let sent = 0;
      const errors = [];
      
      if (k.target === "grup" && k.grupIds?.length) {
        const { sock } = await import("./whatsapp-gratis.js");
        if (sock) {
          for (const gid of k.grupIds) {
            try {
              // Simulasi mengetik (composing)
              await sock.sendPresenceUpdate("composing", gid);
              await tidur(2000 + Math.random() * 3000);
              
              await sock.sendMessage(gid, { text: k.isi });
              sent++;
              await tidur(25000 + Math.random() * 30000);
            } catch (e) {
              errors.push(`Grup ${gid}: ${e.message}`);
            }
          }
        }
      } else if (k.target === "orang" && k.contactIds?.length) {
        // Kirim ke orang-orang tertentu
        for (const kunci of k.contactIds) {
          if (sent >= 100) break;
          try {
            const [channel, ...rest] = kunci.split(":");
            const cid = rest.join(":");
            const c = db.ambil(channel, cid);
            const nama = c?.nama || cid;
            let pesan = k.isi.replace(/{nama}/g, nama);
            if (channel === "whatsapp") {
              const { kirimWAGratis, sock } = await import("./whatsapp-gratis.js");
              if (sock) { await sock.sendPresenceUpdate("composing", `${cid}@s.whatsapp.net`); await tidur(2000 + Math.random() * 3000); }
              await kirimWAGratis(cid, pesan);
            } else {
              await kirimTelegram(cid, pesan);
            }
            sent++;
            await tidur(25000 + Math.random() * 30000);
            if (sent % 15 === 0) await tidur(12 * 60 * 1000);
          } catch (e) {
            errors.push(`${kunci}: ${e.message}`);
          }
        }
      } else {
        const kodeTarget = k.targetKode || "WALI_SANTRI";
        const kontakList = db.filterKontak({ kode: kodeTarget, izin: true, berhenti: false });
        
        // Lampiran brosur jika ada
        let brosurPath = null;
        if (k.brosur === "umum") brosurPath = join(process.cwd(), "brosur-umum.jpg");
        else if (k.brosur === "biaya") brosurPath = join(process.cwd(), "brosur-biaya.jpg");
        
        for (const c of kontakList) {
          if (sent >= 100) break;
          try {
            let pesan = k.isi.replace(/{nama}/g, c.nama || "Bapak/Ibu");
            
            // Variasi salam pembuka/penutup otomatis
            const salamBuka = ["Assalamu'alaikum", "Assalamu'alaikum warahmatullahi wabarakatuh", "Selamat pagi", "Selamat siang"][Math.floor(Math.random() * 4)];
            const salamTutup = ["Wassalamu'alaikum", "Terima kasih", "Jazakumullah khairan", "Semoga bermanfaat"][Math.floor(Math.random() * 4)];
            
            pesan = `${salamBuka} ${c.nama || "Bapak/Ibu"},\n\n${pesan}\n\n${salamTutup}`;
            
            if (c.channel === "whatsapp") {
              const { kirimWAGratis, sock } = await import("./whatsapp-gratis.js");
              
              // Simulasi mengetik
              if (sock) {
                await sock.sendPresenceUpdate("composing", `${c.id}@s.whatsapp.net`);
                await tidur(2000 + Math.random() * 3000);
              }
              
              if (brosurPath && fs.existsSync(brosurPath)) {
                await kirimWAGratis(c.id, pesan);
                await tidur(1000);
                await sock?.sendMessage(`${c.id}@s.whatsapp.net`, {
                  image: fs.readFileSync(brosurPath),
                  caption: k.brosurKeterangan || "Brosur PSB Nurul Abror"
                });
              } else {
                await kirimWAGratis(c.id, pesan);
              }
            } else {
              await kirimTelegram(c.id, pesan);
              if (brosurPath && fs.existsSync(brosurPath)) {
                await tidur(1000);
              }
            }
            
            sent++;
            await tidur(25000 + Math.random() * 30000);
            if (sent % 15 === 0) await tidur(12 * 60 * 1000);
          } catch (e) {
            errors.push(`${c.nama}: ${e.message}`);
          }
        }
      }
      
      // Update last sent (simpan tanggal WIB agar cocok dengan pengecekan)
      db.kirimTerjadwalSimpan({ ...k, terakhirKirim: nowWib.toISOString(), totalTerkirim: (k.totalTerkirim || 0) + sent });
      console.log(`[kirim-terjadwal] "${k.judul}" terkirim ke ${sent} target`);
    }
  } catch (e) {
    console.error("[kirim-terjadwal] Error:", e.message);
  }
}

// ============== EXISTING FUNCTIONS ==============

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
    if (c.terakhirMasuk && now - c.terakhirMasuk < HARI) continue;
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
    
    // NEW: Auto-reminder jadwal mengajar
    await cekDanKirimReminderJadwal();
    
    // NEW: Tagihan otomatis
    await kirimTagihanOtomatis();
    
    // NEW: Kirim terjadwal
    await eksekusiKirimTerjadwal();
  } catch (e) {
    console.error("Penjadwal error:", e);
  } finally {
    sedangJalan = false;
  }
}

// Tambahkan pengecekan setiap menit untuk reminder jadwal (30 menit sebelum)
let timerReminder = null;
export function mulaiReminderJadwal() {
  if (timerReminder) return;
  timerReminder = setInterval(() => {
    cekDanKirimReminderJadwal().catch(e => console.error("[reminder-interval]", e.message));
  }, 60 * 1000); // cek tiap menit
  console.log("Auto-reminder jadwal mengajar aktif (cek tiap menit).");
}

export function stopReminderJadwal() {
  if (timerReminder) clearInterval(timerReminder);
  timerReminder = null;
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
  mulaiReminderJadwal();
  console.log("Follow-up otomatis aktif (dicek tiap 30 menit, jam kirim 08.00-20.00 WIB).");
  console.log("Auto-reminder jadwal mengajar: 30 menit sebelum + rekap 06:30 WIB");
}

export function stopFollowup() {
  clearTimeout(timerAwal);
  clearInterval(timerCek);
  stopReminderJadwal();
  timerAwal = null;
  timerCek = null;
  sudahMulai = false;
}