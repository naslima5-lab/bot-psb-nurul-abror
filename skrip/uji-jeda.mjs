// Uji cepat jeda pintar per-chat (tidak memanggil Groq / WhatsApp).
import { deteksiWaktuAdmin, aktifkanJedaAdmin, sedangDijeda, sisaJeda } from "../src/jeda-admin.js";

const kasus = [
  ["silakan dilanjut", 0],
  ["Ada lagi yang bisa dibantu?", 0],
  ["silakan ditanyakan lagi ya bapak", 0],
  ["mohon tunggu 30 detik", 30_000],
  ["2 menit ya", 120_000],
  ["kita tunggu 5 menit dulu", 300_000],
  ["1 jam lagi panitia buka", 3_600_000],
  ["setengah jam ya", 1_800_000],
  ["sebentar ya bapak", 60_000],
  ["saya akhiri dulu", 3_600_000],
  ["kita akhiri dulu percakapannya", 3_600_000],
  ["terima kasih sudah menghubungi kami", 3_600_000],
  ["sama-sama, bapak", 3_600_000],
  ["sama-sama, ibu", 3_600_000],
  ["selamat beristirahat", 3_600_000],
  ["baik, nanti panitia hubungi kembali", 180_000],
];

let gagal = 0;
for (const [teks, harus] of kasus) {
  const hasil = deteksiWaktuAdmin(teks);
  const ok = hasil === harus;
  if (!ok) gagal++;
  console.log(`${ok ? "OK  " : "SALAH"} ${JSON.stringify(teks)} -> ${hasil} ms (harus ${harus})`);
}

// Jeda hanya berlaku untuk chat yang dituju.
aktifkanJedaAdmin("whatsapp", "628111", "mohon tunggu 1 menit");
console.log("A dijeda:", sedangDijeda("whatsapp", "628111"), "| B dijeda:", sedangDijeda("whatsapp", "628222"));
aktifkanJedaAdmin("whatsapp", "628111", "silakan dilanjut");
console.log("A setelah siaga:", sedangDijeda("whatsapp", "628111"));

// Angka tidak wajar dipotong agar bot tidak mati selamanya.
console.log("cap 999 jam ->", deteksiWaktuAdmin("tunggu 999 jam"), "ms (maks 12 jam)");

console.log(gagal === 0 ? "\nSEMUA UJI LULUS" : `\n${gagal} UJI GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
