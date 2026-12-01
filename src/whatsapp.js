import express from "express";
import { tanganiPesan } from "./pesan.js";
import { notifyAdmin } from "./telegram.js";

const sudahDiproses = new Set();
const FOOTER = "\n\nBalas *BERHENTI* jika tidak ingin menerima info lagi.";

async function panggil(payload) {
  const url = `https://graph.facebook.com/v21.0/${process.env.WA_PHONE_NUMBER_ID}/messages`;
  const r = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
  });
  if (!r.ok) throw new Error(`WA ${r.status}: ${await r.text()}`);
}

const kirimBalasan = (ke, teks) => panggil({ to: ke, text: { body: teks } });

// Pesan otomatis (follow-up/broadcast).
// Di dalam 24 jam setelah pelanggan chat -> teks biasa.
// Di luar 24 jam -> WAJIB memakai template yang sudah disetujui Meta.
export async function kirimWA(ke, isi, { nama = "", terakhirMasuk = 0 } = {}) {
  // Mode gratis (Baileys): tidak ada batas 24 jam dan tidak perlu template.
  if (!process.env.WA_TOKEN) {
    const { kirimWAGratis } = await import("./whatsapp-gratis.js");
    return kirimWAGratis(ke, isi);
  }

  const dalamJendela = Date.now() - terakhirMasuk < 23 * 3600e3;
  if (dalamJendela) return panggil({ to: ke, text: { body: isi + FOOTER } });

  const tpl = process.env.WA_TEMPLATE_NAME;
  if (!tpl) throw new Error("Di luar jendela 24 jam: WA_TEMPLATE_NAME belum diatur");
  const param = (s) => s.replace(/\s*\n+\s*/g, " ").slice(0, 900);
  return panggil({
    to: ke,
    type: "template",
    template: {
      name: tpl,
      language: { code: process.env.WA_TEMPLATE_LANG || "id" },
      components: [{
        type: "body",
        parameters: [
          { type: "text", text: param(nama || "Bapak/Ibu") },
          { type: "text", text: param(isi) },
        ],
      }],
    },
  });
}

async function proses(body) {
  const value = body.entry?.[0]?.changes?.[0]?.value;
  const msg = value?.messages?.[0];
  if (!msg || sudahDiproses.has(msg.id)) return;
  sudahDiproses.add(msg.id);
  if (sudahDiproses.size > 5000) sudahDiproses.clear();

  const dari = msg.from;
  if (msg.type !== "text") {
    await kirimBalasan(dari, "Maaf, saat ini saya hanya bisa membaca pesan teks. Silakan ketik pertanyaan Anda 🙏");
    return;
  }
  try {
    const nama = value.contacts?.[0]?.profile?.name ?? "";
    const { balasan, notif } = await tanganiPesan("whatsapp", dari, nama, msg.text.body);
    await kirimBalasan(dari, balasan);
    for (const n of notif) await notifyAdmin(n);
  } catch (e) {
    console.error(e);
    await kirimBalasan(dari, "Maaf, sedang ada gangguan. Silakan coba lagi sebentar lagi atau hubungi panitia langsung.").catch(() => {});
  }
}

export function startWhatsApp() {
  if (!process.env.WA_TOKEN) {
    console.log(
      process.env.WA_GRATIS === "ya"
        ? "WA_TOKEN kosong — memakai mode WhatsApp GRATIS (QR)."
        : "WA_TOKEN kosong, bot WhatsApp dilewati."
    );
    return;
  }
  const app = express();
  app.use(express.json());

  app.get("/webhook", (req, res) => {
    if (req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === process.env.WA_VERIFY_TOKEN) {
      return res.status(200).send(req.query["hub.challenge"]);
    }
    res.sendStatus(403);
  });
  app.post("/webhook", (req, res) => {
    res.sendStatus(200);
    proses(req.body).catch((e) => console.error(e));
  });

  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Webhook WhatsApp aktif di port ${port} (/webhook)`));
}
