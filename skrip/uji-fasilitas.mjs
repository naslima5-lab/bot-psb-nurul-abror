import { jawab } from "../src/ai.js";

const daftar = [
  "Fasilitas apa saja yang ada di pondok? Ada papan tulis elektronik?",
  "Alamat pondok di mana? Boleh minta link maps-nya?",
  "Saya masih ragu, pondoknya benar-benar ada dan ramai kegiatannya?",
  "Siapa saja pimpinan pondok?",
];

let i = 0;
for (const tanya of daftar) {
  i++;
  const t0 = Date.now();
  try {
    const hasil = await jawab("telegram", 9000 + i, tanya);
    const teks = typeof hasil === "string" ? hasil : hasil.teks;
    console.log(`\n=== ${i}. ${tanya}`);
    console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} detik)`);
    console.log(teks);
  } catch (e) {
    console.log(`\n=== ${i}. GAGAL: ${e.message}`);
  }
}
