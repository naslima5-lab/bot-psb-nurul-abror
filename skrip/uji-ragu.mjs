import { jawab } from "../src/ai.js";
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

const daftar = [
  "Saya masih ragu, pondoknya benar-benar ada dan ramai kegiatannya?",
  "Siapa saja pimpinan pondok?",
];

await tidur(25000);
for (const [i, tanya] of daftar.entries()) {
  const t0 = Date.now();
  const hasil = await jawab("telegram", 9100 + i, tanya);
  const teks = typeof hasil === "string" ? hasil : hasil.teks;
  console.log(`\n=== ${tanya}  (${((Date.now() - t0) / 1000).toFixed(1)} dtk)`);
  console.log(teks);
  await tidur(30000);
}
