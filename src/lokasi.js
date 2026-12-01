// Satu tempat untuk menentukan lokasi penyimpanan.
// Di Hugging Face Spaces, isi BOT_DATA_DIR dan SESI_WA dengan folder /data
// (penyimpanan permanen) supaya kontak dan tautan WhatsApp tidak hilang saat Space restart.
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const AKAR = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DIR_DATA = process.env.BOT_DATA_DIR || join(AKAR, "data");
export const DIR_SESI = process.env.SESI_WA || join(AKAR, "sesi-wa");
