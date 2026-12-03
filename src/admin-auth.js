// Autentikasi multi-admin: 3 akun (Abror, Bima, Sela), session, dan log login/logout.
// Data disimpan di data/admin-users.json & data/admin-log.json (ikut terbackup ke HF).
import fs from "node:fs";
import crypto from "node:crypto";
import { join } from "node:path";
import { DIR_DATA } from "./lokasi.js";

const FILE_USERS = join(DIR_DATA, "admin-users.json");
const FILE_LOG = join(DIR_DATA, "admin-log.json");

const DEFAULT_PASS = process.env.ADMIN_PANEL_PASS || "NurulAbror2026!#";
const AKUN_DEFAULT = [
  { username: "abror", name: "Abror" },
  { username: "bima", name: "Bima" },
  { username: "sela", name: "Sela" },
];

function bacaJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
function tulisJson(file, obj) {
  fs.mkdirSync(DIR_DATA, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2));
}

function buatHash(password, salt = crypto.randomBytes(16).toString("hex")) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString("hex") };
}
function cekHash(password, salt, hash) {
  try { return crypto.scryptSync(password, salt, 64).toString("hex") === hash; } catch { return false; }
}

// Seed akun default bila file belum ada.
function ensureSeed() {
  let users = bacaJson(FILE_USERS, null);
  if (!Array.isArray(users) || !users.length) {
    users = AKUN_DEFAULT.map((a) => {
      const { salt, hash } = buatHash(DEFAULT_PASS);
      return { ...a, salt, hash, dibuat: Date.now() };
    });
    tulisJson(FILE_USERS, users);
  }
  return users;
}

export function daftarUser() {
  return ensureSeed().map((u) => ({ username: u.username, name: u.name, dibuat: u.dibuat }));
}

export function verifikasiLogin(username, password) {
  const users = ensureSeed();
  const u = users.find((x) => x.username.toLowerCase() === String(username).toLowerCase());
  if (!u) return null;
  return cekHash(password, u.salt, u.hash) ? u : null;
}

export function gantiPassword(username, passwordBaru) {
  const users = ensureSeed();
  const u = users.find((x) => x.username === username);
  if (!u) return false;
  const { salt, hash } = buatHash(passwordBaru);
  u.salt = salt; u.hash = hash;
  tulisJson(FILE_USERS, users);
  return true;
}

export function verifikasiPassword(username, password) {
  const users = ensureSeed();
  const u = users.find((x) => x.username === username);
  return u ? cekHash(password, u.salt, u.hash) : false;
}

// ---- Session (di memori; hilang saat restart -> user login ulang) ----
const sesi = new Map(); // token -> { username, exp }
export function buatSesi(username) {
  const token = crypto.randomBytes(24).toString("hex");
  sesi.set(token, { username, exp: Date.now() + 7 * 24 * 3600e3 });
  return token;
}
export function userDariSesi(token) {
  const s = token ? sesi.get(token) : null;
  if (!s) return null;
  if (s.exp < Date.now()) { sesi.delete(token); return null; }
  return s.username;
}
export function hapusSesi(token) { if (token) sesi.delete(token); }

// ---- Log login/logout ----
export function tambahLog(username, aksi, ip = "") {
  const logs = bacaJson(FILE_LOG, []);
  logs.unshift({ waktu: new Date().toISOString(), username, aksi, ip });
  tulisJson(FILE_LOG, logs.slice(0, 500)); // simpan maks 500 entri terakhir
}
export function daftarLog(limit = 100) {
  return bacaJson(FILE_LOG, []).slice(0, limit);
}