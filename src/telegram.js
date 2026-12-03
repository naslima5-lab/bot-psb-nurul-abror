import { Bot, GrammyError, HttpError, InputFile } from "grammy";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { resetRiwayat } from "./ai.js";
import { tanganiPesan } from "./pesan.js";
import { aktifkanJedaAdmin, sedangDijeda } from "./jeda-admin.js";
import * as db from "./db.js";
import { BROSUR, brosurUntuk } from "./brosur.js";

let bot;
const FOOTER = "\n\nKetik BERHENTI jika tidak ingin menerima info lagi.";
const BATAS_PESAN = 4000; // batas Telegram 4096, sisakan ruang aman
const AKAR = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOGO = "logo-nurul-abror-640.png";
const PAMFLET = [BROSUR.umum, BROSUR.biaya];

// ---------------------------------------------------------------- simulasi mengetik
const JEDA_DASAR = 4000; // 4 detik: cukup untuk terasa "sedang menulis"
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

// Lama "mengetik" mengikuti panjang jawaban, maksimal tambahan 5 detik.
function lamaMengetik(panjangTeks) {
  return JEDA_DASAR + Math.min(String(panjangTeks || "").length * 25, 5000);
}

async function simulasiMengetik(ctx, panjangTeks) {
  const total = lamaMengetik(panjangTeks);
  const mulai = Date.now();
  // Aksi "typing" di Telegram hanya bertahan ±5 detik, jadi diperbarui berkala.
  for (;;) {
    await ctx.replyWithChatAction("typing").catch(() => {});
    const sisa = total - (Date.now() - mulai);
    if (sisa <= 0) break;
    await tidur(Math.min(4000, sisa));
  }
}

// ---------------------------------------------------------------- admin
export function daftarAdmin() {
  return String(process.env.ADMIN_CHAT_ID ?? "")
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function adalahAdmin(id) {
  const s = String(id);
  return daftarAdmin().some((a) => a.replace(/^@/, "") === s);
}

// ---------------------------------------------------------------- jeda admin
// Chat wali santri yang dituju saat panitia membalas secara manual.
// Diabaikan (null) bila pesan admin tidak jelas tujuannya.
function tujuanJedaAdmin(ctx) {
  const m = ctx.message;
  const sayaAdmin = adalahAdmin(ctx.from?.id) || Boolean(m.business_connection_id);
  if (!sayaAdmin) return null;

  // Balasan langsung (reply) ke pesan wali santri, termasuk pesan yang diteruskan.
  const idBot = ctx.botInfo?.id ?? ctx.me?.id;
  const asal = m.reply_to_message?.forward_origin?.sender_user?.id ?? m.reply_to_message?.from?.id;
  if (asal && String(asal) !== String(idBot) && !adalahAdmin(asal)) return asal;

  // Percakapan lewat akun Telegram Business: id chat = wali santrinya.
  if (m.business_connection_id && m.chat?.id && !adalahAdmin(m.chat.id)) return m.chat.id;

  return null;
}

function formatLama(ms) {
  const menit = Math.round(ms / 60000);
  if (menit < 1) return `${Math.round(ms / 1000)} detik`;
  if (menit < 60) return `${menit} menit`;
  return `${Math.round(menit / 60)} jam`;
}

// ---------------------------------------------------------------- format
const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Mengubah markdown ringan dari AI menjadi HTML Telegram yang aman.
function keHtml(teks) {
  let s = escapeHtml(teks);
  s = s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  s = s.replace(/(^|\s)__(.+?)__(\s|$)/g, "$1<b>$2</b>$3");
  s = s.replace(/^\s*#{1,6}\s*(.+)$/gm, "<b>$1</b>");
  s = s.replace(/^\s*[*-]\s+/gm, "• ");
  return s;
}

function pecah(teks, batas = BATAS_PESAN) {
  if (teks.length <= batas) return [teks];
  const bagian = [];
  let sisa = teks;
  while (sisa.length > batas) {
    let potong = sisa.lastIndexOf("\n\n", batas);
    if (potong < batas * 0.5) potong = sisa.lastIndexOf("\n", batas);
    if (potong < batas * 0.5) potong = sisa.lastIndexOf(" ", batas);
    if (potong <= 0) potong = batas;
    bagian.push(sisa.slice(0, potong).trim());
    sisa = sisa.slice(potong).trim();
  }
  if (sisa) bagian.push(sisa);
  return bagian.filter(Boolean);
}

// Kirim dengan HTML; bila Telegram menolak formatnya, ulangi sebagai teks biasa.
async function kirimAman(ctx, teks) {
  for (const potong of pecah(teks)) {
    try {
      await ctx.reply(keHtml(potong), { parse_mode: "HTML", link_preview_options: { is_disabled: true } });
    } catch (e) {
      if (e instanceof GrammyError && e.error_code === 400) {
        await ctx.reply(potong, { link_preview_options: { is_disabled: true } });
      } else {
        throw e;
      }
    }
  }
}

// ---------------------------------------------------------------- keluar
export async function notifyAdmin(teks) {
  if (!bot) return;
  const tujuan = daftarAdmin().filter((a) => /^-?\d+$/.test(a)); // hanya ID angka
  if (!tujuan.length) {
    console.warn("ADMIN_CHAT_ID kosong atau bukan ID angka; notifikasi admin tidak terkirim.");
    return;
  }
  for (const id of tujuan) {
    try {
      await bot.api.sendMessage(id, teks, { link_preview_options: { is_disabled: true } });
    } catch (e) {
      console.error(`Gagal kirim notifikasi admin ke ${id}:`, e.message);
    }
  }
}

// Notifikasi dashboard ke Telegram + WhatsApp admin
export async function notifyDashboard(aksi, status, detail = "") {
  const emoji = status === "sukses" ? "✅" : status === "proses" ? "⏳" : status === "gagal" ? "❌" : "ℹ️";
  const teks = `${emoji} *Dashboard Admin PSB*\n\n*${aksi}*\nStatus: ${status.toUpperCase()}${detail ? "\nDetail: " + detail : ""}\nWaktu: ${new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB`;
  
  // Kirim ke Telegram admin
  await notifyAdmin(teks);
  
  // Kirim ke WhatsApp admin (nomor dari env NOTIF_WA_ADMIN atau default)
  const waAdmin = process.env.NOTIF_WA_ADMIN || "6281961919191";
  try {
    const { kirimWAGratis } = await import("./whatsapp-gratis.js");
    await kirimWAGratis(waAdmin, teks.replace(/\*/g, "*"));
    console.log(`[notif] Dashboard notif terkirim ke WA ${waAdmin}`);
  } catch (e) {
    console.warn(`[notif] Gagal kirim WA admin: ${e.message}`);
  }
}

// Kirim notifikasi progress (untuk proses yang sedang berjalan)
export async function notifyProgress(aksi, pesan) {
  const teks = `⏳ *Dashboard Admin PSB*\n\n*${aksi}*\n${pesan}\nWaktu: ${new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB`;
  await notifyAdmin(teks);
  
  const waAdmin = process.env.NOTIF_WA_ADMIN || "6281961919191";
  try {
    const { kirimWAGratis } = await import("./whatsapp-gratis.js");
    await kirimWAGratis(waAdmin, teks);
  } catch (e) {
    console.warn(`[notif] Gagal kirim WA progress: ${e.message}`);
  }
}

// kirim gambar (mis. QR WhatsApp) ke admin
export async function kirimFotoAdmin(gambar, keterangan) {
  if (!bot) return false;
  const tujuan = daftarAdmin().filter((a) => /^-?\d+$/.test(a));
  if (!tujuan.length) return false;
  let terkirim = false;
  for (const id of tujuan) {
    try {
      const berkas = Buffer.isBuffer(gambar) ? gambar : Buffer.from(gambar);
      await bot.api.sendPhoto(id, new InputFile(berkas, "qr-whatsapp.png"), {
        caption: keterangan,
        link_preview_options: { is_disabled: true },
      });
      terkirim = true;
    } catch (e) {
      console.error(`Gagal kirim gambar ke ${id}:`, e.message);
    }
  }
  return terkirim;
}

// dipakai penjadwal follow-up (hanya ke yang sudah pernah menekan Start)
export async function kirimTelegram(id, isi) {
  if (!bot) throw new Error("Bot Telegram belum aktif");
  await bot.api.sendMessage(id, isi + FOOTER, { link_preview_options: { is_disabled: true } });
}

// ---------------------------------------------------------------- perintah
const PERINTAH = [
  { command: "start", description: "Mulai percakapan dengan admin PSB" },
  { command: "help", description: "Bantuan dan cara bertanya" },
  { command: "reset", description: "Mulai percakapan baru (hapus konteks)" },
  { command: "biaya", description: "Pamflet & rincian biaya PSB" },
  { command: "id", description: "Tampilkan ID Telegram Anda" },
];

// perintah khusus panitia (hanya muncul di chat admin)
const PERINTAH_ADMIN = [
  { command: "tautkan", description: "Buat kode tautan WhatsApp baru" },
  { command: "qr", description: "Kirim gambar QR WhatsApp untuk di-scan" },
  { command: "status", description: "Status bot dan jumlah kontak" },
  { command: "laporan", description: "Laporan calon pendaftar" },
];

const PESAN_BANTUAN = `**Yang bisa saya bantu**
Tanyakan seputar penerimaan santri baru Pondok Pesantren Nurul Abror:
• Program & jenjang pendidikan
• Syarat dan alur pendaftaran
• Biaya dan cara pembayaran
• Fasilitas, asrama, keamanan
• Tahfidz, bahasa, dan kegiatan santri
• Lokasi dan jadwal kunjungan

**Perintah**
/start — mulai percakapan
/reset — mulai percakapan baru
/biaya — kirim pamflet & rincian biaya
/id — lihat ID Telegram Anda
/help — bantuan ini

Perintah /laporan dan /status khusus panitia.`;

function pasangPerintah(b) {
  b.command("start", async (ctx) => {
    db.catatMasuk("telegram", ctx.from.id, { nama: ctx.from.first_name });
    resetRiwayat("telegram", ctx.from.id);
    const nama = ctx.from.first_name ? ` ${ctx.from.first_name}` : "";
    const teks =
      `Assalamu'alaikum warahmatullahi wabarakatuh${nama} 🤝\n\n` +
      `Kami dari Tim Pelayanan Panitia Penerimaan Santri Baru (PSB) Pondok Pesantren Nurul Abror, Pamarayan, Serang, Banten. Senang sekali Bapak/Ibu berkenan mampir 😊\n\n` +
      `Silakan tanyakan seputar program, fasilitas, jadwal, syarat, biaya, kesetaraan ijazah, dan cara pendaftaran. Insya Allah kami bantu dengan senang hati; bila perlu keputusan panitia, kami sambungkan langsung.\n\n` +
      `Ketik /help untuk panduan, /biaya untuk pamflet dan rincian biaya, /reset untuk memulai percakapan baru.`;

    const logo = join(AKAR, "assets", LOGO);
    try {
      if (existsSync(logo)) {
        return await ctx.replyWithPhoto(new InputFile(logo), { caption: teks });
      }
    } catch (e) {
      console.error("Foto logo gagal dikirim:", e.message);
    }
    return kirimAman(ctx, teks);
  });

  b.command("help", (ctx) => {
    db.catatMasuk("telegram", ctx.from.id, { nama: ctx.from.first_name });
    return kirimAman(ctx, PESAN_BANTUAN);
  });

  b.command("reset", (ctx) => {
    resetRiwayat("telegram", ctx.from.id);
    return kirimAman(ctx, "Percakapan direset. Silakan bertanya kembali 🙏");
  });

  b.command("id", (ctx) => {
    return kirimAman(
      ctx,
      `ID Telegram Anda: ${ctx.from.id}\nUsername: ${ctx.from.username ? "@" + ctx.from.username : "(tidak ada)"}\n\nID angka ini yang dipakai untuk ADMIN_CHAT_ID di file .env.`
    );
  });

  b.command("biaya", async (ctx) => {
    db.catatMasuk("telegram", ctx.from.id, { nama: ctx.from.first_name });
    for (const p of PAMFLET) {
      if (!existsSync(p.jalur)) continue;
      try {
        await ctx.replyWithPhoto(new InputFile(p.jalur), { caption: p.keterangan });
      } catch (e) {
        console.error("[telegram] gagal kirim pamflet:", e.message);
      }
    }
    return kirimAman(
      ctx,
      "Pamflet di atas boleh dibagikan ke keluarga 🙏 Ingin saya jelaskan syarat berkas atau alur pendaftarannya?"
    );
  });

  b.command("status", async (ctx) => {
    if (!adalahAdmin(ctx.from.id)) return kirimAman(ctx, "Perintah ini khusus panitia.");
    const r = db.ringkasan();
    return kirimAman(
      ctx,
      `**Status bot**\nModel AI: ${process.env.GROQ_MODEL || "belum diatur"}\nFollow-up otomatis: ${process.env.FOLLOWUP_AKTIF === "ya" ? "aktif" : "nonaktif"}\nWhatsApp: ${process.env.WA_TOKEN ? "aktif" : "belum aktif"}\nTotal kontak: ${r.total}\nCalon pendaftar: ${r.leads.length}`
    );
  });

  b.command("laporan", async (ctx) => {
    if (!adalahAdmin(ctx.from.id)) return kirimAman(ctx, "Perintah ini khusus panitia.");
    const r = db.ringkasan();
    const daftar =
      r.leads
        .slice(-15)
        .map(
          (c) =>
            `- ${c.lead.nama_calon || "?"} (${c.lead.jenjang || "?"}) wali: ${c.lead.nama_wali || c.nama || "?"} [${c.channel}:${c.id}]`
        )
        .join("\n") || "- belum ada";
    return kirimAman(
      ctx,
      `**Laporan PSB**\nTotal kontak: ${r.total} (Telegram ${r.telegram}, WhatsApp ${r.whatsapp})\nAktif 7 hari: ${r.aktif7hari}\nBerhenti: ${r.berhenti}\n\nCalon pendaftar terbaru:\n${daftar}`
    );
  });

  b.command("tautkan", async (ctx) => {
    if (!adalahAdmin(ctx.from.id)) return kirimAman(ctx, "Perintah ini khusus panitia.");
    db.catatMasuk("telegram", ctx.from.id, { nama: ctx.from.first_name });
    try {
      const { kodeTautanBaru } = await import("./whatsapp-gratis.js");
      const { kode, nomor } = await kodeTautanBaru();
      return kirimAman(
        ctx,
        `**Kode tautan WhatsApp**\n\`${kode}\`\n\n` +
          `Di HP nomor ${nomor}:\nWhatsApp > Perangkat Tertaut > Tautkan Perangkat > Tautkan dengan nomor telepon > masukkan kode di atas.\n\n` +
          `Kode berlaku beberapa menit. Bila kedaluwarsa, kirim /tautkan lagi.`
      );
    } catch (e) {
      return kirimAman(
        ctx,
        `Gagal membuat kode tautan: ${e.message}\n\n` +
          "Pastikan WA_PAIRING_NUMBER di .env benar (format 62…), lalu kirim /tautkan lagi."
      );
    }
  });

  b.command("qr", async (ctx) => {
    if (!adalahAdmin(ctx.from.id)) return kirimAman(ctx, "Perintah ini khusus panitia.");
    try {
      const { gambarQrTerkini } = await import("./whatsapp-gratis.js");
      const gambar = await gambarQrTerkini();
      if (!gambar) {
        return kirimAman(
          ctx,
          "Belum ada QR aktif. Pastikan WA_GRATIS=ya di .env dan bot baru dijalankan (QR muncul otomatis tiap 20-60 detik)."
        );
      }
      return await ctx.replyWithPhoto(new InputFile(gambar, "qr-whatsapp.png"), {
        caption:
          "Scan dengan WhatsApp nomor 08170171071:\nWhatsApp > Perangkat Tertaut > Tautkan Perangkat > Scan QR.\n\n" +
          "QR berlaku ±20-60 detik. Bila kedaluwarsa, kirim /qr lagi.",
      });
    } catch (e) {
      return kirimAman(ctx, `Gagal mengirim QR: ${e.message}`);
    }
  });

  b.on("message:text", async (ctx) => {
    const u = ctx.from;
    const nama = `${u.first_name ?? ""}${u.username ? " @" + u.username : ""}`.trim();

    // Panitia manusia ikut membalas: bot diam dulu khusus chat itu, dan balasan
    // admin TIDAK diteruskan ke Groq AI.
    const target = tujuanJedaAdmin(ctx);
    if (target) {
      const lama = aktifkanJedaAdmin("telegram", target, ctx.message.text);
      await ctx
        .reply(
          lama > 0
            ? `Baik, bot saya diamkan ${formatLama(lama)} untuk chat itu, lalu aktif lagi sendiri.`
            : "Baik, bot aktif kembali untuk chat itu."
        )
        .catch(() => {});
      return;
    }

    // Chat wali yang sedang dalam masa jeda: bot benar-benar diam.
    if (sedangDijeda("telegram", u.id)) return;

    try {
      // Simulasi mengetik: aksi "typing" dikirim lebih dulu, lalu jawaban menyusul
      // setelah jeda yang menyesuaikan panjang balasan.
      await ctx.replyWithChatAction("typing").catch(() => {});
      const hasil = await tanganiPesan("telegram", u.id, u.first_name ?? "", ctx.message.text);
      if (!hasil) return; // panitia sedang menangani chat ini
      const { balasan, notif, kirimBrosurUmum, kirimBrosurBiaya } = hasil;
      await simulasiMengetik(ctx, balasan);
      await kirimAman(ctx, balasan);

      // Brosur menyusul hanya bila memang ditanyakan (biaya / brosur umum).
      const brosur = brosurUntuk({ kirimBrosurUmum, kirimBrosurBiaya });
      if (brosur) {
        await ctx.replyWithChatAction("upload_photo").catch(() => {});
        await tidur(1200);
        await ctx
          .replyWithPhoto(new InputFile(brosur.jalur), { caption: brosur.keterangan })
          .catch((e) => console.error("[telegram] gagal kirim brosur:", e.message));
      }

      for (const n of notif) await notifyAdmin(n);
    } catch (e) {
      console.error("Gagal menangani pesan dari", u.id, "-", e.message);
      await ctx
        .reply(
          `Maaf${u.first_name ? " " + u.first_name : ""}, sedang ada gangguan teknis pada sistem kami 🙏\nSilakan coba lagi sebentar lagi, atau hubungi panitia langsung di WhatsApp 08170171071.`
        )
        .catch(() => {});
    }
  });

  b.on(["message:photo", "message:document", "message:voice", "message:audio", "message:video", "message:sticker"], async (ctx) => {
    if (sedangDijeda("telegram", ctx.from?.id)) return;
    await kirimAman(ctx, "Maaf, saya belum bisa membaca gambar, dokumen, atau voice note. Silakan ketik pertanyaan Anda dalam bentuk teks 🙏");
  });

  b.on("message", async (ctx) => {
    if (sedangDijeda("telegram", ctx.from?.id)) return;
    await kirimAman(ctx, "Silakan ketik pertanyaan Anda dalam bentuk teks 🙏");
  });

  b.catch((err) => {
    const e = err.error;
    if (e instanceof GrammyError) {
      if (e.error_code === 403) {
        console.warn("Bot diblokir atau tidak bisa mengirim ke pengguna:", e.description);
        return;
      }
      console.error("Telegram API error:", e.description);
      return;
    }
    if (e instanceof HttpError) return console.error("Gagal menghubungi server Telegram:", e.message);
    console.error("Bot error:", e?.message ?? e);
  });
}

// ---------------------------------------------------------------- start
export async function startTelegram() {
  const token = String(process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token) {
    console.warn("TELEGRAM_BOT_TOKEN kosong di .env, bot Telegram dilewati.");
    return;
  }

  bot = new Bot(token);
  pasangPerintah(bot);

  // Percobaan ulang saat jaringan sedang bermasalah (getMe gagal sesaat).
  let me = null;
  for (let n = 1; n <= 3 && !me; n++) {
    try {
      me = await bot.api.getMe();
    } catch (e) {
      const pesan = String(e?.message ?? e);
      const tokenSalah = /401|unauthorized/i.test(pesan);
      if (tokenSalah || n === 3) {
        console.error(
          tokenSalah
            ? "Token Telegram ditolak (401). Periksa TELEGRAM_BOT_TOKEN di .env."
            : `Telegram belum bisa dihubungi (${pesan}). Periksa koneksi internet, lalu jalankan ulang bot.`
        );
        bot = undefined;
        return;
      }
      console.warn(`Telegram belum merespons (percobaan ${n}/3), mencoba lagi...`);
      await new Promise((r) => setTimeout(r, 4000));
    }
  }

  try {
    console.log(`Bot Telegram terhubung sebagai @${me.username}`);
    await bot.api.setMyCommands(PERINTAH).catch((e) => console.warn("Gagal memasang menu perintah:", e.message));
    const idAdmin = String(process.env.ADMIN_CHAT_ID ?? "").split(",")[0].trim();
    if (/^\d+$/.test(idAdmin)) {
      await bot.api
        .setMyCommands([...PERINTAH, ...PERINTAH_ADMIN], { scope: { type: "chat", chat_id: Number(idAdmin) } })
        .catch(() => {});
    }
    await bot.api.setMyDescription(
      "Tim Pelayanan Penerimaan Santri Baru (PSB) Pondok Pesantren Nurul Abror, Pamarayan, Serang, Banten. Tanya program, syarat, biaya, kesetaraan ijazah, dan cara daftar."
    ).catch(() => {});
    await bot.api.setMyShortDescription(
      "Tim Pelayanan PSB Pondok Pesantren Nurul Abror. Tanya program, syarat, biaya, dan cara daftar."
    ).catch(() => {});
  } catch (e) {
    console.error("Gagal menyiapkan bot Telegram:", e.message);
    bot = undefined;
    return;
  }

  try {
    await bot.start({
      drop_pending_updates: false,
      onStart: async (info) => {
        console.log(`Bot Telegram berjalan sebagai @${info.username}. Menunggu pesan...`);
        // Kabari panitia bahwa bot siap, sekaligus menguji jalur notifikasi admin.
        await notifyAdmin(
          `✅ Bot PSB aktif\n@${info.username} siap menerima pesan calon wali santri.\nModel AI: ${process.env.GROQ_MODEL || "-"}\nWaktu: ${new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB`
        );
      },
    });
  } catch (e) {
    if (String(e.message).includes("409")) {
      console.error(
        "Tidak bisa start: bot ini sedang berjalan di tempat lain.\nMatikan proses lama dulu (tutup jendela lama, atau `taskkill /IM node.exe /F`), lalu jalankan lagi."
      );
    } else {
      console.error("Bot Telegram berhenti karena error:", e.message);
    }
  }
}

export async function stopTelegram() {
  try {
    await bot?.stop();
  } catch {
    /* diabaikan saat mematikan program */
  }
}
