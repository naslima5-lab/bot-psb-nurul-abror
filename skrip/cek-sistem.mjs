// Pemeriksa kesehatan sistem bot PSB. Jalankan: npm run cek
import fs from "node:fs";

const hijau = (s) => `\x1b[32m${s}\x1b[0m`;
const merah = (s) => `\x1b[31m${s}\x1b[0m`;
const kuning = (s) => `\x1b[33m${s}\x1b[0m`;

let gagal = 0;
const ok = (label, detail = "") => console.log(`${hijau("✓")} ${label}${detail ? " — " + detail : ""}`);
const no = (label, detail = "") => {
  gagal++;
  console.log(`${merah("✗")} ${label}${detail ? " — " + detail : ""}`);
};
const warn = (label, detail = "") => console.log(`${kuning("!")} ${label}${detail ? " — " + detail : ""}`);

console.log("\n================ CEK SISTEM BOT PSB ================\n");

// 1. Node
const major = Number(process.versions.node.split(".")[0]);
if (major >= 20) ok("Node.js", `v${process.versions.node}`);
else no("Node.js terlalu lama", `v${process.versions.node}, butuh 20.6+`);

// 2. File penting
for (const f of ["index.js", "knowledge.md", "kampanye.json", ".env"]) {
  if (fs.existsSync(new URL("../" + f, import.meta.url))) ok(`File ${f}`);
  else no(`File ${f} tidak ditemukan`);
}

// 3. Variabel .env
const t = (k) => String(process.env[k] ?? "").trim();
if (t("GROQ_API_KEY").startsWith("gsk_")) ok("GROQ_API_KEY terisi");
else no("GROQ_API_KEY kosong / salah format");

if (t("TELEGRAM_BOT_TOKEN").includes(":")) ok("TELEGRAM_BOT_TOKEN terisi");
else no("TELEGRAM_BOT_TOKEN kosong");

const admins = t("ADMIN_CHAT_ID").split(/[,;\s]+/).filter(Boolean);
if (!admins.length) no("ADMIN_CHAT_ID kosong");
else if (admins.every((a) => /^-?\d+$/.test(a))) ok("ADMIN_CHAT_ID", admins.join(", "));
else no("ADMIN_CHAT_ID harus ID ANGKA, bukan username", admins.join(", "));

// 4. Koneksi Telegram
if (t("TELEGRAM_BOT_TOKEN")) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${t("TELEGRAM_BOT_TOKEN")}/getMe`, {
      signal: AbortSignal.timeout(15000),
    });
    const d = await r.json();
    if (d.ok) ok("Token Telegram valid", "@" + d.result.username);
    else no("Token Telegram ditolak", d.description);
  } catch (e) {
    no("Tidak bisa menghubungi Telegram", e.message);
  }
}

// 5. Model AI benar-benar bisa menjawab
if (t("GROQ_API_KEY")) {
  const model = t("GROQ_MODEL") || "openai/gpt-oss-120b";
  try {
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${t("GROQ_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: 10,
        reasoning_effort: /gpt-oss/i.test(model) ? "low" : undefined,
        messages: [{ role: "user", content: "ping" }],
      }),
      signal: AbortSignal.timeout(30000),
    });
    const d = await r.json();
    if (r.ok) ok("Model AI aktif", model);
    else no("Model AI tidak bisa dipakai", `${model} → ${d.error?.message ?? r.status}`);
  } catch (e) {
    no("Gagal menghubungi Groq", e.message);
  }
}

// 6. Daftar model yang tersedia (bantuan bila model salah)
if (t("GROQ_API_KEY") && gagal) {
  try {
    const r = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${t("GROQ_API_KEY")}` },
      signal: AbortSignal.timeout(20000),
    });
    const d = await r.json();
    const daftar = (d.data ?? []).map((m) => m.id).filter((id) => /oss|qwen|allam|llama-3/i.test(id));
    if (daftar.length) warn("Model yang tersedia untuk kunci ini", daftar.join(", "));
  } catch {
    /* abaikan */
  }
}

// 7. Data kontak
try {
  const j = JSON.parse(fs.readFileSync(new URL("../data/kontak.json", import.meta.url), "utf8"));
  ok("data/kontak.json", `${Object.keys(j).length} kontak`);
} catch {
  warn("data/kontak.json belum ada", "akan dibuat otomatis saat ada pesan pertama");
}

console.log("\n====================================================");
if (gagal) console.log(merah(`${gagal} masalah ditemukan. Perbaiki dulu sebelum menjalankan bot.`));
else console.log(hijau("Semua pemeriksaan lolos. Bot siap dijalankan: npm start"));
console.log("====================================================\n");
process.exit(gagal ? 1 : 0);
