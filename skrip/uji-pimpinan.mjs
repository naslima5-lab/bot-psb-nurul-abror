// Uji jawaban AI soal nama & gelar pimpinan.
import { jawab } from "../src/ai.js";

const tanya = "Siapa nama lengkap pimpinan pondok dan gelarnya?";
const mulai = Date.now();
const hasil = await jawab("telegram", 9901, tanya);
console.log(`=== ${tanya}  (${((Date.now() - mulai) / 1000).toFixed(1)} dtk)`);
console.log(hasil.teks);
