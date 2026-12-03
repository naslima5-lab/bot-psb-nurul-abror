// Integrasi Google Contacts (People API) via OAuth2.
// Membutuhkan env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, dan (opsional) GOOGLE_REDIRECT_URI.
import fs from "node:fs";
import crypto from "node:crypto";
import { join } from "node:path";
import { DIR_DATA } from "./lokasi.js";

const FILE = join(DIR_DATA, "google-token.json");
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/contacts.readonly";

function bacaToken() {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return null; }
}
function simpanToken(t) {
  fs.mkdirSync(DIR_DATA, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(t, null, 2));
}

// Penyimpanan state sementara (lindungi dari CSRF) — cukup di memori proses.
const states = new Map();
export function buatState() {
  const s = crypto.randomUUID();
  states.set(s, Date.now() + 10 * 60 * 1000); // berlaku 10 menit
  return s;
}
export function cekState(s) {
  const ok = !!s && states.has(s) && states.get(s) > Date.now();
  states.delete(s);
  return ok;
}

export function siapGoogle() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}
export function sudahTerhubung() {
  return !!bacaToken()?.refresh_token;
}

export function urlAuth(redirectUri) {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    state: buatState(),
  });
  return AUTH_URL + "?" + p.toString();
}

export async function tukarKode(code, redirectUri) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) throw new Error("Gagal tukar kode: " + (await res.text()).slice(0, 300));
  const tok = await res.json();
  const lama = bacaToken() || {};
  simpanToken({
    ...lama,
    access_token: tok.access_token,
    refresh_token: tok.refresh_token || lama.refresh_token,
    expiry: Date.now() + (tok.expires_in || 3600) * 1000,
  });
}

async function accessToken() {
  const t = bacaToken();
  if (!t) throw new Error("Belum terhubung ke Google");
  if (t.expiry && t.expiry > Date.now() + 60_000) return t.access_token;
  if (!t.refresh_token) throw new Error("Sesi Google kedaluwarsa, hubungkan ulang");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: t.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) throw new Error("Gagal menyegarkan token Google");
  const tok = await res.json();
  simpanToken({ ...t, access_token: tok.access_token, expiry: Date.now() + (tok.expires_in || 3600) * 1000 });
  return tok.access_token;
}

// Ambil semua koneksi (kontak) dari Google Contacts.
export async function ambilKontak() {
  const at = await accessToken();
  const semua = [];
  let pageToken;
  do {
    const url = new URL("https://people.googleapis.com/v1/people/me/connections");
    url.searchParams.set("personFields", "names,phoneNumbers,emailAddresses");
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${at}` } });
    if (!res.ok) throw new Error("Gagal ambil kontak: " + (await res.text()).slice(0, 300));
    const data = await res.json();
    semua.push(...(data.connections || []));
    pageToken = data.nextPageToken;
  } while (pageToken);

  return semua
    .map((p) => ({
      nama: p.names?.[0]?.displayName || "",
      phone: p.phoneNumbers?.[0]?.value || "",
    }))
    .filter((c) => c.phone && c.phone.replace(/\D/g, "").length >= 9);
}

export function putusGoogle() {
  try { fs.unlinkSync(FILE); } catch { /* abaikan */ }
}