// Logika bersama untuk Telegram dan WhatsApp
import { jawab } from "./ai.js";
import * as db from "./db.js";
import { sedangDijeda } from "./jeda-admin.js";

export async function tanganiPesan(channel, id, nama, teks) {
  // Panitia manusia sedang membalas chat ini: bot diam total untuk chat ini saja.
  // Mengembalikan undefined supaya pemanggil tidak mengirim apa pun.
  if (sedangDijeda(channel, id)) return;

  const cmd = db.deteksiPerintah(teks);
  if (cmd) {
    db.catatMasuk(channel, id, { nama });
    db.ubah(channel, id, { berhenti: cmd === "stop" });
    return {
      balasan:
        cmd === "stop"
          ? "Baik, kami tidak akan mengirim info lagi. Jazakumullah khairan 🙏 Anda tetap boleh bertanya kapan saja di sini. Ketik LANJUT jika ingin menerima info lagi."
          : "Alhamdulillah, terima kasih 🙏 Kami akan kembali berbagi info seputar penerimaan santri baru.",
      notif: [],
    };
  }

  const c = db.catatMasuk(channel, id, { nama, pertanyaan: teks });
  const { teks: balasan, eskalasi, lead, kirimBrosurUmum, kirimBrosurBiaya } = await jawab(channel, id, teks);
  const notif = [];

  if (lead) {
    const gabung = { ...(c.lead ?? {}), ...Object.fromEntries(Object.entries(lead).filter(([, v]) => v)) };
    db.ubah(channel, id, { lead: gabung, nama: c.nama || gabung.nama_wali || "" });
    if (!c.leadDinotif && (gabung.nama_calon || gabung.jenjang)) {
      db.ubah(channel, id, { leadDinotif: true });
      notif.push(
        `🌟 Calon pendaftar (${channel})\nKontak: ${nama || "-"} (${channel === "whatsapp" ? "wa.me/" : ""}${id})\nData: ${JSON.stringify(gabung)}`
      );
    }
  }
  if (eskalasi) {
    notif.push(
      `📩 Perlu bantuan panitia (${channel})\nDari: ${nama || "-"} (${channel === "whatsapp" ? "wa.me/" : ""}${id})\nPesan: ${teks}`
    );
  }
  return { balasan, notif, kirimBrosurUmum: Boolean(kirimBrosurUmum), kirimBrosurBiaya: Boolean(kirimBrosurBiaya) };
}
