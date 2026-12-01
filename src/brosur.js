// Satu sumber kebenaran untuk dua brosur PSB.
// Berkas gambar disimpan di akar proyek: brosur-umum.jpg dan brosur-biaya.jpg.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const AKAR = join(dirname(fileURLToPath(import.meta.url)), "..");

export const BROSUR = {
  umum: {
    jenis: "umum",
    berkas: "brosur-umum.jpg",
    jalur: join(AKAR, "brosur-umum.jpg"),
    keterangan:
      "Brosur Penerimaan Santri Baru Pondok Pesantren Nurul Abror 2027/2028.\n\n" +
      "Gelombang 1: 9 November 2026 - 28 Februari 2027\n" +
      "Gelombang 2: 1 Maret 2027 - 31 Mei 2027\n\n" +
      "Kuota terbatas. Informasi & pendaftaran: WhatsApp 08170171071",
  },
  biaya: {
    jenis: "biaya",
    berkas: "brosur-biaya.jpg",
    jalur: join(AKAR, "brosur-biaya.jpg"),
    keterangan:
      "Pamflet & rincian biaya PSB 2027/2028.\n\n" +
      "Total pembayaran awal: putra Rp 5.450.000 - putri Rp 5.550.000.\n" +
      "Informasi & pendaftaran: WhatsApp 08170171071",
  },
};

// Mengembalikan brosur yang harus dikirim: biaya lebih diutamakan bila keduanya aktif.
export function brosurUntuk({ kirimBrosurUmum = false, kirimBrosurBiaya = false } = {}) {
  const pilih = kirimBrosurBiaya ? BROSUR.biaya : kirimBrosurUmum ? BROSUR.umum : null;
  if (!pilih) return null;
  return existsSync(pilih.jalur) ? pilih : null;
}
