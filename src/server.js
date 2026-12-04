// Server HTTP kecil: halaman QR untuk Hugging Face Spaces (port 7860),
// endpoint kesehatan, endpoint sinkronisasi cadangan dua arah, dan dashboard admin.
import express from "express";
import QRCode from "qrcode";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { DIR_DATA, DIR_SESI } from "./lokasi.js";
import * as db from "./db.js";
import { notifyDashboard, notifyProgress } from "./telegram.js";
import * as auth from "./admin-auth.js";

const AKAR = join(dirname(fileURLToPath(import.meta.url)), "..");

// Template pesan peringatan bahaya/kegawatdaruratan (maks 1500 karakter untuk yang kustom).
const TEMPLATE_BAHAYA = [
  { id: "gempa", nama: "Gempa Bumi", teks: "⚠️ PERINGATAN GEMPA BUMI. Warga pesantren diminta tetap tenang, keluar dari bangunan, berkumpul di lapangan aman. Jauhi kaca & aliran listrik." },
  { id: "kebakaran", nama: "Kebakaran", teks: "🔥 PERINGATAN KEBAKARAN. Segera evakuasi lewat jalur aman, matikan listrik, hubungi petugas. Jangan panik dan tertib." },
  { id: "maling", nama: "Maling / Kriminalitas", teks: "🚨 WASPADA. Laporan maling di lingkungan. Kunci kamar, jaga barang berharga, laporkan gerak-gerik mencurigakan ke pos keamanan." },
  { id: "banjir", nama: "Banjir", teks: "🌊 PERINGATAN BANJIR. Naik ke area lebih tinggi, matikan listrik, jangan menerjang arus. Pantau informasi resmi." },
  { id: "kesehatan", nama: "Wabah / Penyakit", teks: "🦠 INFO KESEHATAN. Waspada wabah. Jaga kebersihan, cuci tangan, laporkan gejala sakit ke UKS pesantren." },
  { id: "kustom", nama: "Tulis Sendiri (maks 1500 karakter)", teks: "" },
];

// Kunci sinkronisasi memakai awalan "data/..." dan "sesi-wa/..." supaya tetap
// sama walau foldernya dipindah (mis. ke /data pada penyimpanan permanen).
function keJalur(relatif) {
  if (relatif.startsWith("data/")) return join(DIR_DATA, relatif.slice("data/".length));
  if (relatif.startsWith("sesi-wa/")) return join(DIR_SESI, relatif.slice("sesi-wa/".length));
  return null;
}

const BERKAS_CADANGAN = ["data/kontak.json", "data/jadwal-terkirim.json", "sesi-wa/creds.json"];

// Folder sesi ikut dicadangkan supaya perangkat tertaut bisa dipulihkan di server lain.
function daftarBerkasSesi() {
  const hasil = [];
  try {
    for (const nama of fs.readdirSync(DIR_SESI)) {
      if (!nama.endsWith(".json")) continue;
      hasil.push(`sesi-wa/${nama}`);
    }
  } catch {
    // folder belum ada: wajar bila WhatsApp belum pernah ditautkan
  }
  return hasil;
}

function bacaBerkas(relatif) {
  try {
    const jalur = keJalur(relatif);
    return jalur ? fs.readFileSync(jalur, "base64") : null;
  } catch {
    return null;
  }
}

const halaman = (judul, isi) => `<!doctype html>
<html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${judul}</title>
<style>
 body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b2b26;color:#eaf7f2;
      margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
 .kartu{background:#0f3a33;border:1px solid #1f6b5c;border-radius:20px;padding:28px 26px;max-width:520px;
         width:100%;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.35)}
 h1{font-size:19px;margin:0 0 6px} p{font-size:14px;line-height:1.6;color:#bfe3d8;margin:8px 0}
 img{width:100%;max-width:360px;image-rendering:pixelated;background:#fff;border-radius:12px;padding:10px}
 .ok{display:inline-block;background:#14b87a;color:#04241c;font-weight:700;border-radius:999px;padding:8px 18px;font-size:14px}
 .tunggu{display:inline-block;background:#ffcf5c;color:#3a2a00;font-weight:700;border-radius:999px;padding:8px 16px;font-size:13px}
 code{background:#08221d;padding:2px 6px;border-radius:6px;font-size:12px}
</style></head>
<body><div class="kartu">${isi}</div></body></html>`;

const halamanAdmin = (judul, isi) => `<!doctype html>
<html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${judul}</title>
<style>
  *{box-sizing:border-box}
  body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b2b26;color:#eaf7f2;margin:0;padding:20px}
  .container{max-width:1200px;margin:0 auto}
  header{display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;padding-bottom:15px;border-bottom:1px solid #1f6b5c}
  h1{font-size:22px;margin:0}
  .tabs{display:flex;gap:8px;margin-bottom:20px;flex-wrap:wrap}
  .tab{background:#0f3a33;border:1px solid #1f6b5c;padding:10px 16px;border-radius:8px;cursor:pointer;color:#eaf7f2;font-size:14px;transition:all .2s}
  .tab:hover{background:#14b87a;color:#04241c}
  .tab.active{background:#14b87a;color:#04241c;border-color:#14b87a}
  .panel{display:none;background:#0f3a33;border:1px solid #1f6b5c;border-radius:12px;padding:20px}
  .panel.active{display:block}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;margin-bottom:20px}
  .card{background:#08221d;border:1px solid #1f6b5c;border-radius:10px;padding:16px}
  .card h3{margin:0 0 10px;font-size:15px;color:#14b87a}
  .stat{font-size:28px;font-weight:700;color:#eaf7f2}
  .form-group{margin-bottom:16px}
  label{display:block;margin-bottom:6px;font-size:13px;color:#bfe3d8}
  input,select,textarea{width:100%;background:#08221d;border:1px solid #1f6b5c;color:#eaf7f2;padding:10px 12px;border-radius:8px;font-size:14px}
  input:focus,select:focus,textarea:focus{outline:none;border-color:#14b87a}
  button{background:#14b87a;color:#04241c;border:none;padding:10px 20px;border-radius:8px;font-weight:600;cursor:pointer;font-size:14px}
  button:hover{background:#18d48c}
  button.secondary{background:#1f6b5c;color:#eaf7f2}
  button.danger{background:#c0392b;color:#fff}
  button:disabled{opacity:0.5;cursor:not-allowed}
  table{width:100%;border-collapse:collapse;font-size:13px}
  th,td{padding:10px;text-align:left;border-bottom:1px solid #1f6b5c}
  th{background:#08221d;color:#14b87a;font-weight:600}
  tr:hover{background:#08221d}
  .badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600}
  .badge-calon{background:#3498db;color:#fff}
  .badge-wali{background:#2ecc71;color:#fff}
  .badge-guru{background:#f39c12;color:#fff}
  .badge-alumni{background:#9b59b6;color:#fff}
  .badge-donatur{background:#e74c3c;color:#fff}
  .badge-empty{background:#7f8c8d;color:#fff}
  .login-form{max-width:400px;margin:40px auto;padding:30px;background:#0f3a33;border:1px solid #1f6b5c;border-radius:16px}
  .login-form h2{margin:0 0 20px;text-align:center;color:#14b87a}
  .alert{padding:12px;border-radius:8px;margin-bottom:16px;font-size:13px}
  .alert-error{background:#c0392b22;border:1px solid #c0392b;color:#f5b7b1}
  .alert-success{background:#14b87a22;border:1px solid #14b87a;color:#7ddfb5}
  .textarea-rows{height:100px;resize:vertical}
  .checkbox-label{display:flex;align-items:center;gap:8px;cursor:pointer}
  .modal{display:none;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,.7);z-index:1000;align-items:center;justify-content:center}
  .modal.active{display:flex}
  .modal-content{background:#0f3a33;border:1px solid #1f6b5c;border-radius:12px;padding:24px;max-width:600px;width:90%;max-height:80vh;overflow:auto}
  .modal-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}
  .modal-header h3{margin:0;color:#14b87a}
  .btn-close{background:none;border:none;color:#bfe3d8;font-size:24px;cursor:pointer}
  .stats-row{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:20px}
  .stat-box{flex:1;min-width:150px;background:#08221d;border:1px solid #1f6b5c;border-radius:10px;padding:16px;text-align:center}
  .stat-box .num{font-size:24px;font-weight:700;color:#14b87a}
  .stat-box .label{font-size:12px;color:#bfe3d8;margin-top:4px}
  .form-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
  .progress{height:6px;background:#08221d;border-radius:3px;overflow:hidden;margin-top:8px}
  .progress-bar{height:100%;background:#14b87a;transition:width .3s}
  .log-area{background:#08221d;border:1px solid #1f6b5c;border-radius:8px;padding:12px;font-family:monospace;font-size:12px;max-height:300px;overflow:auto;color:#bfe3d8}
  .log-line{margin:2px 0}
  .log-info{color:#3498db}
  .log-success{color:#2ecc71}
  .log-warn{color:#f39c12}
  .log-error{color:#e74c3c}
  #toast-wrap{position:fixed;top:16px;right:16px;z-index:9999;display:flex;flex-direction:column;gap:10px;max-width:340px;pointer-events:none}
  .toast{pointer-events:auto;display:flex;align-items:flex-start;gap:10px;background:#0b2b24;border:1px solid #1f6b5c;border-left:4px solid #14b87a;border-radius:10px;padding:12px 14px;color:#eafff7;box-shadow:0 8px 28px rgba(0,0,0,.45);animation:toastIn .28s ease;font-size:13px}
  .toast.err{border-left-color:#e74c3c}
  .toast.warn{border-left-color:#f39c12}
  .toast.info{border-left-color:#3498db}
  .toast .t-ic{font-size:18px;line-height:1.2}
  .toast .t-tt{font-weight:700;margin-bottom:2px}
  .toast .t-dt{font-size:12px;color:#bfe3d8;word-break:break-word}
  .toast.hide{animation:toastOut .25s ease forwards}
  @keyframes toastIn{from{opacity:0;transform:translateX(40px)}to{opacity:1;transform:translateX(0)}}
  @keyframes toastOut{to{opacity:0;transform:translateX(40px)}}
</style>
<script>
// Tab switching
function showTab(tabName) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.getElementById('panel-' + tabName).classList.add('active');
  event.target.classList.add('active');
  loadTabData(tabName);
}

// Status bar
function toast(icon, title, detail, type) {
  const wrap = document.getElementById('toast-wrap');
  if (!wrap) return;
  const t = type || (icon === '❌' ? 'err' : icon === '⚠️' ? 'warn' : icon === 'ℹ️' ? 'info' : 'ok');
  const el = document.createElement('div');
  el.className = 'toast ' + t;
  el.innerHTML = '<span class="t-ic">' + icon + '</span><div><div class="t-tt"></div><div class="t-dt"></div></div>';
  el.querySelector('.t-tt').textContent = title || '';
  el.querySelector('.t-dt').textContent = detail || '';
  wrap.appendChild(el);
  const hapus = () => { el.classList.add('hide'); setTimeout(() => el.remove(), 260); };
  const timer = setTimeout(hapus, 4500);
  el.addEventListener('click', () => { clearTimeout(timer); hapus(); });
  while (wrap.children.length > 5) wrap.firstChild.remove();
}
function showStatus(icon, title, detail) {
  const bar = document.getElementById('status-bar');
  document.getElementById('status-icon').textContent = icon;
  document.getElementById('status-title').textContent = title;
  document.getElementById('status-detail').textContent = detail;
  bar.style.display = 'block';
  toast(icon, title, detail);
  setTimeout(() => { bar.style.display = 'none'; }, 10000);
}
window.addEventListener('error', (e) => { toast('❌', 'Terjadi Kesalahan', e.message || 'Error tidak diketahui', 'err'); });
window.addEventListener('unhandledrejection', (e) => { toast('❌', 'Aksi Gagal', (e.reason && e.reason.message) || String(e.reason) || 'Gagal memproses permintaan', 'err'); });

function loadTabData(tabName) {
  if (tabName === 'kontak') loadKontak();
  if (tabName === 'tagihan') loadTagihan();
  if (tabName === 'jadwal') loadJadwal();
  if (tabName === 'kirim') loadKirim();
  if (tabName === 'grup') loadGrup();
  if (tabName === 'tarik') muatTarik();
}

// Load functions
let _cariTimer = null;
function debounceCari() {
  clearTimeout(_cariTimer);
  _cariTimer = setTimeout(loadKontak, 300);
}
async function loadKontak() {
  const kode = document.getElementById('filter-kategori')?.value || '';
  const q = document.getElementById('cari-kontak')?.value || '';
  const params = new URLSearchParams();
  if (kode) params.set('kode', kode);
  if (q.trim().length >= 2) params.set('q', q.trim());
  const qs = params.toString();
  const res = await fetch('/admin/api/kontak' + (qs ? ('?' + qs) : ''));
  const data = await res.json();
  const tbody = document.querySelector('#tabel-kontak tbody');
  tbody.innerHTML = data.map(c => \`
    <tr>
      <td><input type="checkbox" class="kontak-cb" value="\${c.channel}:\${c.id}" onchange="perbaruiBulk()"></td>
      <td>\${c.nama || '-'}</td>
      <td>\${c.id}</td>
      <td>\${c.channel}</td>
      <td><span class="badge badge-\${(c.kode || 'empty').toLowerCase()}">\${c.kode || '-'}</span></td>
      <td>\${c.tidakAktif ? '<span style="color:#f39c12">⚠️ Tidak Aktif</span>' : (c.keterangan || '-')}</td>
      <td>\${c.izin ? '✅' : '❌'}</td>
      <td>\${c.berhenti ? '⛔' : '✅'}</td>
      <td>
        <button class="secondary" onclick="editKontak('\${c.channel}', '\${c.id}')">Edit</button>
        <button class="danger" onclick="hapusKontak('\${c.channel}', '\${c.id}')">Hapus</button>
      </td>
    </tr>\`).join('');
  perbaruiBulk();
  muatStatusKlasifikasi();
}

async function muatStatusKlasifikasi() {
  try {
    const res = await fetch('/admin/api/kontak/klasifikasi-status');
    const d = await res.json();
    const el = document.getElementById('klasifikasi-sisa');
    if (el) el.textContent = d.sisa > 0 ? (d.sisa + ' kontak belum berkategori') : '✅ semua kontak sudah berkategori';
    if (!document.getElementById('aturan-kategori')?.value) {
      const r = await fetch('/admin/api/kontak/aturan');
      const da = await r.json();
      const ta = document.getElementById('aturan-kategori');
      if (ta && da.aturan) ta.value = da.aturan;
    }
  } catch {}
}

async function simpanAturan() {
  const aturan = document.getElementById('aturan-kategori')?.value || '';
  const r = await fetch('/admin/api/kontak/aturan', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({aturan})});
  const d = await r.json();
  showStatus(d.success ? '✅' : '❌', d.success ? 'Aturan Disimpan' : 'Gagal', d.success ? 'AI akan mengikuti aturan ini saat klasifikasi' : (d.error || ''));
}

// ===== Pilih massal & terapkan kategori =====
function toggleSemua(cb) {
  document.querySelectorAll('.kontak-cb').forEach(x => { x.checked = cb.checked; });
  perbaruiBulk();
}
function perbaruiBulk() {
  const dipilih = [...document.querySelectorAll('.kontak-cb:checked')];
  const bar = document.getElementById('bulk-bar');
  const cnt = document.getElementById('bulk-count');
  if (bar) bar.style.display = dipilih.length ? 'flex' : 'none';
  if (cnt) cnt.textContent = dipilih.length + ' dipilih';
  const semua = document.getElementById('pilih-semua');
  const total = document.querySelectorAll('.kontak-cb').length;
  if (semua) semua.checked = total > 0 && dipilih.length === total;
}
async function terapkanMassal() {
  const keys = [...document.querySelectorAll('.kontak-cb:checked')].map(x => x.value);
  if (!keys.length) { showStatus('❌','Kosong','Pilih minimal satu kontak'); return; }
  const kode = document.getElementById('bulk-kategori').value;
  showStatus('⏳','Menerapkan...', keys.length + ' kontak → ' + (kode || '(kosong)'));
  const r = await fetch('/admin/api/kontak/kategori-massal', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({keys, kode})});
  const d = await r.json();
  showStatus(d.success ? '✅' : '❌', d.success ? 'Kategori Diterapkan' : 'Gagal', d.success ? (d.diubah + ' kontak diperbarui') : (d.error || ''));
  loadKontak();
}

async function klasifikasiAI() {
  showStatus('⏳', 'Klasifikasi AI Dimulai', 'AI mengelompokkan kontak per batch. Biarkan jendela ini terbuka.');
  let totalDiproses = 0;
  try {
    while (true) {
      const res = await fetch('/admin/api/kontak/klasifikasi-ai', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({limit:40})});
      const d = await res.json();
      if (d.error) { showStatus('❌','Klasifikasi Gagal', d.error); return; }
      totalDiproses += (d.diproses || 0);
      muatStatusKlasifikasi();
      if (!d.sisa || d.diproses === 0) break;
      showStatus('⏳','Klasifikasi Berjalan...', totalDiproses + ' kontak diproses, sisa ' + d.sisa);
      await new Promise(r => setTimeout(r, 1500));
    }
    showStatus('✅','Klasifikasi Selesai', totalDiproses + ' kontak dikelompokkan');
    loadKontak();
  } catch (e) { showStatus('❌','Error', e.message); }
}

async function loadTagihan() {
  const res = await fetch('/admin/api/tagihan');
  const data = await res.json();
  const container = document.getElementById('daftar-tagihan');
  if (!data.length) { container.innerHTML = '<p style="color:#7f8c8d">Belum ada tagihan. Klik + Buat Tagihan.</p>'; return; }
  container.innerHTML = data.map(t => \`
    <div class="card" style="margin-bottom:12px">
      <h3>\${t.judul}</h3>
      <p style="font-size:13px;color:#bfe3d8">Target: \${t.targetKode || 'WALI_SANTRI'} | Aktif: \${t.aktif ? '✅' : '❌'}</p>
      <p style="font-size:12px;white-space:pre-wrap">\${t.isi}</p>
      <div style="margin-top:8px">
        <button onclick="kirimTagihan('\${t.id}')">Kirim Sekarang</button>
        <button class="danger" onclick="hapusTagihan('\${t.id}')">Hapus</button>
      </div>
    </div>\`).join('');
}

async function loadJadwal() {
  const res = await fetch('/admin/api/jadwal');
  const data = await res.json();
  const tbody = document.querySelector('#tabel-jadwal tbody');
  tbody.innerHTML = data.map(j => \`
    <tr>
      <td>\${j.hari}</td><td>\${j.jam}</td><td>\${j.mataPelajaran || '-'}</td>
      <td>\${j.kelas || '-'}</td><td>\${j.namaGuru || '-'}</td><td>\${j.nomorWA || '-'}</td>
      <td>\${j.aktif ? '✅' : '❌'}</td>
      <td>
        <button class="secondary" onclick="editJadwal('\${j.id}')">Edit</button>
        <button class="danger" onclick="hapusJadwal('\${j.id}')">Hapus</button>
      </td>
    </tr>\`).join('');
}

async function loadKirim() {
  const res = await fetch('/admin/api/kirim');
  const data = await res.json();
  const tbody = document.querySelector('#tabel-kirim tbody');
  const targetLabel = (k) => {
    if (k.target === 'grup') return '👥 ' + (k.grupIds?.length || 0) + ' grup';
    if (k.target === 'orang') return '👤 ' + (k.contactIds?.length || 0) + ' orang';
    return k.targetKode || k.target || '-';
  };
  const ulangLabel = (k) => {
    const u = k.ulangan || 'sekali';
    if (u === 'mingguan') return 'Mingguan/' + (['Min','Sen','Sel','Rab','Kam','Jum','Sab'][k.hariMinggu ?? 0]);
    if (u === 'harian') return 'Harian';
    return 'Sekali';
  };
  tbody.innerHTML = data.map(k => \`
    <tr>
      <td>\${k.judul}</td>
      <td>\${targetLabel(k)}</td>
      <td>\${k.waktu || '-'}<br><span style="color:#14b87a;font-size:12px">\${ulangLabel(k)}</span></td>
      <td>\${k.brosur || '-'}</td><td>\${k.aktif ? '✅' : '❌'}</td>
      <td>
        <button onclick="eksekusiKirim('\${k.id}')">Kirim</button>
        <button class="danger" onclick="hapusKirim('\${k.id}')">Hapus</button>
      </td>
    </tr>\`).join('');
  muatStatusAntrean();
}

async function muatStatusAntrean() {
  try {
    const r = await fetch('/admin/api/antrean/status');
    const d = await r.json();
    const el = document.getElementById('antrian-info');
    if (el) el.textContent = d.pending + ' menunggu • ' + d.selesai + ' selesai • ' + d.gagal + ' gagal (total ' + d.total + ')';
    const st = document.getElementById('stat-terkirim');
    if (st) st.textContent = d.selesai;
    const sa = document.getElementById('stat-antrean');
    if (sa) sa.textContent = d.pending;
  } catch {}
}
async function batalkanAntrian() {
  if (!confirm('Batalkan SEMUA pesan yang belum terkirim? Tidak bisa dibatalkan.')) return;
  showStatus('⏳', 'Membatalkan...', 'Menghapus antrian yang belum terkirim');
  try {
    const r = await fetch('/admin/api/antrean/batal', {method:'POST'});
    const d = await r.json();
    showStatus(d.success ? '✅' : '❌', d.success ? 'Antrian Dibatalkan' : 'Gagal', d.success ? (d.dibatalkan + ' pesan dibatalkan') : (d.error || ''));
    muatStatusAntrean();
  } catch (e) { showStatus('❌', 'Error', e.message); }
}
async function muatGagal() {
  const box = document.getElementById('daftar-gagal');
  if (!box) return;
  box.innerHTML = '<div style="color:#bfe3d8;font-size:13px">⏳ Memuat...</div>';
  try {
    const r = await fetch('/admin/api/antrean/gagal');
    const d = await r.json();
    if (!d.length) { box.innerHTML = '<div style="color:#2ecc71;font-size:13px">✅ Tidak ada pesan gagal.</div>'; return; }
    box.innerHTML = d.map(x => \`<div style="border-top:1px solid #123;padding:6px 0;font-size:13px"><span style="color:#f87171">❌</span> <strong>\${x.nama || '-'}</strong> — \${x.id}<br><span style="color:#bfe3d8;font-size:12px">Alasan: \${x.error || '-'}</span></div>\`).join('');
  } catch (e) { box.innerHTML = '<div style="color:#f87171;font-size:13px">Gagal memuat: ' + e.message + '</div>'; }
}
async function pulihkanKontak() {
  showStatus('⏳', 'Memulihkan Kontak...', 'Mengembalikan nomor yang terlanjur dihapus dari data antrian');
  try {
    const r = await fetch('/admin/api/kontak/pulihkan', {method:'POST'});
    const d = await r.json();
    showStatus(d.success ? '✅' : '❌', d.success ? 'Pulihkan Selesai' : 'Gagal', d.success ? (d.dipulihkan + ' kontak dikembalikan') : (d.error || ''));
    loadKontak();
  } catch (e) { showStatus('❌', 'Error', e.message); }
}
async function muatTarik() {
  const box = document.getElementById('daftar-tarik');
  if (!box) return;
  box.innerHTML = '<div style="color:#bfe3d8;font-size:13px">⏳ Memuat...</div>';
  try {
    const r = await fetch('/admin/api/tarik/list');
    const d = await r.json();
    if (!d.length) { box.innerHTML = '<div style="color:#2ecc71;font-size:13px">Belum ada pesan terkirim yang bisa ditarik.</div>'; return; }
    box.innerHTML = d.map(x => \`<label style="display:flex;gap:8px;padding:6px;border-bottom:1px solid #123;cursor:pointer"><input type="checkbox" class="tarik-cb" value="\${x.idx}"><span style="flex:1;color:\${x.channel==='grup'?'#3498db':'inherit'}">\${x.nama || '-'}</span><span style="color:#14b87a;font-size:12px">\${x.jid}</span></label>\`).join('');
  } catch (e) { box.innerHTML = '<div style="color:#f87171;font-size:13px">Gagal: ' + e.message + '</div>'; }
}
async function tarikSemua() {
  const idxs = [...document.querySelectorAll('.tarik-cb:checked')].map(cb => Number(cb.value));
  if (!idxs.length) { showStatus('❌', 'Belum Ada Pilihan', 'Centang minimal satu pesan (atau pilih semua dulu)'); return; }
  if (!confirm('Tarik ' + idxs.length + ' pesan untuk semua + kirim ucapan maaf?')) return;
  showStatus('⏳', 'Menyiapkan Tarik...', idxs.length + ' pesan akan ditarik bertahap');
  try {
    const r = await fetch('/admin/api/tarik', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({indices:idxs})});
    const d = await r.json();
    showStatus(d.success ? '✅' : '❌', d.success ? 'Pesan Masuk Antrian Tarik' : 'Gagal', d.success ? (d.ditambah + ' pesan akan ditarik bertahap + maaf') : (d.error || ''));
    muatTarik();
  } catch (e) { showStatus('❌', 'Error', e.message); }
}

async function loadGrup() {
  const res = await fetch('/admin/api/grup/refresh', {method:'POST'});
  const data = await res.json();
  const tbody = document.querySelector('#tabel-grup tbody');
  const status = document.getElementById('grup-status');
  if (data.error) { status.textContent = data.error; return; }
  status.textContent = data.groups.length + ' grup ditemukan (centang untuk dipakai di pengiriman)';
  tbody.innerHTML = data.groups.map(g => \`
    <tr>
      <td><input type="checkbox" class="grup-cb" value="\${g.id}" data-subject="\${g.subject}"></td>
      <td>\${g.subject}</td><td>\${g.id}</td><td>\${g.participants}</td>
    </tr>\`).join('');
}

// Modal functions
function bukaModalTambahKontak() {
  const modal = document.createElement('div');
  modal.className = 'modal active';
  modal.innerHTML = \`
    <div class="modal-content">
      <div class="modal-header"><h3>Tambah Kontak</h3><button class="btn-close" onclick="this.closest('.modal').remove()">×</button></div>
      <form id="form-tambah-kontak">
        <div class="form-group"><label>Channel</label><select name="channel"><option value="whatsapp">WhatsApp</option><option value="telegram">Telegram</option></select></div>
        <div class="form-group"><label>Nomor/ID</label><input name="id" required placeholder="628123456789"></div>
        <div class="form-group"><label>Nama</label><input name="nama" placeholder="Nama Wali/Guru"></div>
        <div class="form-group"><label>Kategori</label><select name="kode">
          <option value="">-</option><option value="CALON_SANTRI">CALON_SANTRI</option><option value="WALI_SANTRI">WALI_SANTRI</option>
          <option value="GURU">GURU</option><option value="ALUMNI">ALUMNI</option><option value="DONATUR">DONATUR</option>
        </select></div>
        <div class="form-group"><label>Keterangan</label><input name="keterangan" placeholder="Iuran SPP Januari"></div>
        <div class="form-group"><label class="checkbox-label"><input type="checkbox" name="izin" checked> Izin dihubungi</label></div>
        <button type="submit">Simpan</button>
      </form>
    </div>\`;
  document.body.appendChild(modal);
  modal.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = Object.fromEntries(fd);
    body.izin = fd.has('izin');
    const res = await fetch('/admin/api/kontak', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
    if (res.ok) { modal.remove(); loadKontak(); alert('Kontak tersimpan'); }
    else { const err = await res.json(); alert('Error: ' + err.error); }
  });
}

function bukaModalTambahTagihan() {
  const modal = document.createElement('div');
  modal.className = 'modal active';
  modal.innerHTML = \`
    <div class="modal-content">
      <div class="modal-header"><h3>Buat Tagihan/Pengumuman</h3><button class="btn-close" onclick="this.closest('.modal').remove()">×</button></div>
      <form id="form-tambah-tagihan">
        <div class="form-group"><label>Judul</label><input name="judul" required placeholder="Iuran SPP Januari"></div>
        <div class="form-group"><label>Target Kode</label><select name="targetKode">
          <option value="WALI_SANTRI">WALI_SANTRI</option><option value="GURU">GURU</option>
          <option value="CALON_SANTRI">CALON_SANTRI</option><option value="ALUMNI">ALUMNI</option><option value="DONATUR">DONATUR</option>
        </select></div>
        <div class="form-group"><label>Isi Pesan (pakai {nama} & {keterangan})</label><textarea name="isi" class="textarea-rows" required placeholder="Assalamu'alaikum {nama},&#10;&#10;Berikut rincian iuran:&#10;{keterangan}"></textarea></div>
        <div class="form-group"><label>Keterangan Default</label><input name="keteranganDefault" placeholder="Rp 550.000"></div>
        <div class="form-group"><label>Jadwal</label><select name="jadwal"><option value="manual">Manual</option><option value="harian">Harian</option><option value="mingguan">Mingguan</option><option value="bulanan">Bulanan</option></select></div>
        <div class="form-group"><label class="checkbox-label"><input type="checkbox" name="aktif" checked> Aktif</label></div>
        <button type="submit">Simpan</button>
      </form>
    </div>\`;
  document.body.appendChild(modal);
  modal.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = Object.fromEntries(fd);
    body.aktif = fd.has('aktif');
    body.otomatis = body.jadwal !== 'manual';
    const res = await fetch('/admin/api/tagihan', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
    if (res.ok) { modal.remove(); loadTagihan(); alert('Tagihan tersimpan'); }
    else { const err = await res.json(); alert('Error: ' + err.error); }
  });
}

function bukaModalTambahJadwal() {
  const modal = document.createElement('div');
  modal.className = 'modal active';
  modal.innerHTML = \`
    <div class="modal-content">
      <div class="modal-header"><h3>Tambah Jadwal Mengajar</h3><button class="btn-close" onclick="this.closest('.modal').remove()">×</button></div>
      <form id="form-tambah-jadwal">
        <div class="form-row">
          <div class="form-group"><label>Hari</label><select name="hari">
            <option>Senin</option><option>Selasa</option><option>Rabu</option><option>Kamis</option>
            <option>Jumat</option><option>Sabtu</option><option>Minggu</option>
          </select></div>
          <div class="form-group"><label>Jam</label><input name="jam" required placeholder="07:30"></div>
        </div>
        <div class="form-group"><label>Mata Pelajaran/Kitab</label><input name="mataPelajaran" required placeholder="Tahfidz 1 Juz"></div>
        <div class="form-group"><label>Kelas</label><input name="kelas" placeholder="Kelas 1A"></div>
        <div class="form-group"><label>Nama Guru</label><input name="namaGuru" required placeholder="Ustadz Ahmad"></div>
        <div class="form-group"><label>Nomor WA Guru</label><input name="nomorWA" required placeholder="628123456789"></div>
        <div class="form-group"><label class="checkbox-label"><input type="checkbox" name="aktif" checked> Aktif</label></div>
        <button type="submit">Simpan</button>
      </form>
    </div>\`;
  document.body.appendChild(modal);
  modal.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = Object.fromEntries(fd);
    body.aktif = fd.has('aktif');
    const res = await fetch('/admin/api/jadwal', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
    if (res.ok) { modal.remove(); loadJadwal(); alert('Jadwal tersimpan'); }
    else { const err = await res.json(); alert('Error: ' + err.error); }
  });
}

function bukaModalTambahKirim() {
  const modal = document.createElement('div');
  modal.className = 'modal active';
  modal.innerHTML = \`
    <div class="modal-content">
      <div class="modal-header"><h3>Buat Pengiriman Terjadwal</h3><button class="btn-close" onclick="this.closest('.modal').remove()">×</button></div>
      <form id="form-tambah-kirim">
        <div class="form-group"><label>Judul</label><input name="judul" required placeholder="Piket Hari Ini / Bersih-bersih / Keliling"></div>
        <div class="form-group"><label>Target</label><select name="target" id="kirim-target"><option value="kontak">Kontak (pilih kode)</option><option value="grup">Grup WA (pilih grup)</option><option value="orang">Orang Tertentu (pilih kontak)</option></select></div>
        <div class="form-group" id="kirim-kode-wrap"><label>Kode Target (jika kontak)</label><select name="targetKode">
          <option value="WALI_SANTRI">WALI_SANTRI</option><option value="GURU">GURU</option>
          <option value="CALON_SANTRI">CALON_SANTRI</option><option value="ALUMNI">ALUMNI</option><option value="DONATUR">DONATUR</option>
        </select></div>
        <div class="form-group" id="kirim-grup-wrap" style="display:none">
          <label>Grup Tujuan (centang grup yang akan dikirimi — tidak semua grup)</label>
          <div style="margin-bottom:8px"><button type="button" class="secondary" onclick="muatGrupKeModal()">🔄 Muat Ulang Daftar Grup</button></div>
          <div id="kirim-grup-list" style="max-height:220px;overflow-y:auto;border:1px solid #1f6b5c;border-radius:8px;padding:8px;background:#061a16">
            <div style="color:#bfe3d8;font-size:13px">Klik "Muat Ulang Daftar Grup" untuk mengambil grup dari WhatsApp.</div>
          </div>
          <div id="kirim-grup-info" style="margin-top:8px;font-size:12px;color:#bfe3d8"></div>
        </div>
        <div class="form-group" id="kirim-orang-wrap" style="display:none">
          <label>Orang Tujuan (centang kontak)</label>
          <div style="margin-bottom:8px"><button type="button" class="secondary" onclick="muatOrangKeModal()">🔄 Muat Kontak</button></div>
          <div id="kirim-orang-list" style="max-height:220px;overflow-y:auto;border:1px solid #1f6b5c;border-radius:8px;padding:8px;background:#061a16">
            <div style="color:#bfe3d8;font-size:13px">Klik "Muat Kontak" untuk mengambil daftar kontak.</div>
          </div>
        </div>
        <div class="form-group"><label>Waktu (ISO)</label><input name="waktu" required placeholder="2025-03-15T18:30:00+07:00"></div>
        <div class="form-group"><label>Ulangan</label><select name="ulangan" id="kirim-ulangan" onchange="gantiUlanganKirim()"><option value="sekali">Sekali (tanggal tertentu)</option><option value="harian">Harian (setiap hari)</option><option value="mingguan">Mingguan (hari tertentu)</option></select></div>
        <div class="form-group" id="kirim-hari-wrap" style="display:none"><label>Hari (untuk ulangan mingguan)</label><select name="hariMinggu" id="kirim-hari"><option value="1">Senin</option><option value="2">Selasa</option><option value="3">Rabu</option><option value="4">Kamis</option><option value="5">Jumat</option><option value="6">Sabtu</option><option value="0">Minggu</option></select></div>
        <div class="form-group"><label>Isi Pesan</label><textarea name="isi" class="textarea-rows" required placeholder="Assalamu'alaikum {nama},..."></textarea></div>
        <div class="form-group"><label>Brosur Lampiran</label><select name="brosur"><option value="">Tidak ada</option><option value="umum">Brosur Umum</option><option value="biaya">Brosur Biaya</option></select></div>
        <div class="form-group"><label>Keterangan Brosur</label><input name="brosurKeterangan" placeholder="Brosur PSB 2027/2028"></div>
        <div class="form-group"><label class="checkbox-label"><input type="checkbox" name="aktif" checked> Aktif</label></div>
        <button type="submit">Simpan</button>
      </form>
    </div>\`;
  document.body.appendChild(modal);
  const targetSel = modal.querySelector('#kirim-target');
  const kodeWrap = modal.querySelector('#kirim-kode-wrap');
  const grupWrap = modal.querySelector('#kirim-grup-wrap');
  const orangWrap = modal.querySelector('#kirim-orang-wrap');
  targetSel.addEventListener('change', () => {
    const v = targetSel.value;
    kodeWrap.style.display = (v === 'kontak') ? 'block' : 'none';
    grupWrap.style.display = (v === 'grup') ? 'block' : 'none';
    orangWrap.style.display = (v === 'orang') ? 'block' : 'none';
    if (v === 'grup') muatGrupKeModal();
    if (v === 'orang') muatOrangKeModal();
  });
  modal.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = Object.fromEntries(fd);
    body.aktif = fd.has('aktif');
    if (body.target === 'grup') {
      const ids = [...modal.querySelectorAll('#kirim-grup-list input[type=checkbox]:checked')].map(cb => cb.value);
      if (!ids.length) { showStatus('❌', 'Belum Ada Grup Dipilih', 'Centang minimal satu grup tujuan'); return; }
      body.grupIds = ids;
      body.targetKode = '';
    } else if (body.target === 'orang') {
      const ids = [...modal.querySelectorAll('#kirim-orang-list input[type=checkbox]:checked')].map(cb => cb.value);
      if (!ids.length) { showStatus('❌', 'Belum Ada Orang Dipilih', 'Centang minimal satu kontak tujuan'); return; }
      body.contactIds = ids;
      body.targetKode = '';
    }
    if (body.ulangan !== 'mingguan') body.hariMinggu = undefined;
    const res = await fetch('/admin/api/kirim', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
    if (res.ok) {
      modal.remove(); loadKirim();
      const ket = body.target === 'grup' ? (body.grupIds.length + ' grup') : body.target === 'orang' ? (body.contactIds.length + ' orang') : ('kode ' + body.targetKode);
      showStatus('✅', 'Pengiriman Tersimpan', ket + ' | Ulangan: ' + (body.ulangan || 'sekali'));
    } else { const err = await res.json(); showStatus('❌', 'Gagal Menyimpan', err.error); }
  });
}

function gantiUlanganKirim() {
  const v = document.getElementById('kirim-ulangan').value;
  document.getElementById('kirim-hari-wrap').style.display = (v === 'mingguan') ? 'block' : 'none';
}

async function muatOrangKeModal() {
  const list = document.getElementById('kirim-orang-list');
  if (!list) return;
  list.innerHTML = '<div style="color:#bfe3d8;font-size:13px">⏳ Mengambil kontak...</div>';
  try {
    const res = await fetch('/admin/api/kontak');
    const data = await res.json();
    const orang = data.filter(c => c.izin !== false && !c.berhenti);
    list.innerHTML = orang.map(c => \`<label style="display:flex;gap:8px;padding:6px 4px;border-bottom:1px solid #123;cursor:pointer"><input type="checkbox" value="\${c.channel}:\${c.id}"><span style="flex:1">\${c.nama || c.id}</span><span style="color:#14b87a;font-size:12px">\${c.channel === 'whatsapp' ? 'WA' : 'TG'}</span></label>\`).join('') || '<div style="color:#bfe3d8">Tidak ada kontak.</div>';
  } catch (e) { list.innerHTML = '<div style="color:#f87171">Gagal: ' + e.message + '</div>'; }
}

async function muatGrupKeModal() {
  const list = document.getElementById('kirim-grup-list');
  const info = document.getElementById('kirim-grup-info');
  if (!list) return;
  list.innerHTML = '<div style="color:#bfe3d8;font-size:13px">⏳ Mengambil daftar grup...</div>';
  try {
    const res = await fetch('/admin/api/grup/refresh', {method:'POST'});
    const data = await res.json();
    if (data.error) { list.innerHTML = '<div style="color:#f87171;font-size:13px">' + data.error + '</div>'; return; }
    if (!data.groups.length) { list.innerHTML = '<div style="color:#bfe3d8;font-size:13px">Tidak ada grup. Pastikan WhatsApp tersambung.</div>'; return; }
    list.innerHTML = data.groups.map(g => \`
      <label style="display:flex;align-items:center;gap:8px;padding:6px 4px;border-bottom:1px solid #123;cursor:pointer">
        <input type="checkbox" value="\${g.id}">
        <span style="flex:1">\${g.subject}</span>
        <span style="color:#14b87a;font-size:12px">\${g.participants} anggota</span>
      </label>\`).join('');
    info.textContent = data.groups.length + ' grup tersedia. Centang hanya yang perlu dikirimi.';
  } catch (e) {
    list.innerHTML = '<div style="color:#f87171;font-size:13px">Gagal: ' + e.message + '</div>';
  }
}

// ===== Impor Google Contacts =====
async function muatStatusGoogle() {
  try {
    const res = await fetch('/admin/api/google/status');
    const d = await res.json();
    const st = document.getElementById('google-status');
    const btnC = document.getElementById('google-connect-btn');
    const btnI = document.getElementById('google-import-btn');
    const btnP = document.getElementById('google-putus-btn');
    if (!d.siap) { st.textContent = '❌ Belum dikonfigurasi (isi GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET).'; return; }
    if (d.terhubung) {
      st.innerHTML = '✅ Terhubung ke Google Contacts.';
      btnC.style.display = 'none'; btnI.style.display = 'inline-block'; btnP.style.display = 'inline-block';
    } else {
      st.innerHTML = '⚠️ Siap, tetapi belum terhubung. Klik "Hubungkan Google".';
      btnC.style.display = 'inline-block'; btnI.style.display = 'none'; btnP.style.display = 'none';
    }
  } catch (e) { document.getElementById('google-status').textContent = 'Gagal cek status: ' + e.message; }
}
async function imporGoogle() {
  const el = document.getElementById('google-hasil');
  el.innerHTML = '<div style="color:#bfe3d8">⏳ Mengambil & mengimpor kontak dari Google...</div>';
  showStatus('⏳', 'Impor Google Contacts...', 'Mengambil kontak dari akun Google');
  try {
    const res = await fetch('/admin/api/google/import', {method:'POST'});
    const d = await res.json();
    if (d.error) { el.innerHTML = '<div style="color:#f87171">Gagal: ' + d.error + '</div>'; showStatus('❌','Gagal',d.error); return; }
    el.innerHTML = '<div style="color:#14b87a;font-weight:600">✅ Selesai: ' + d.baru + ' kontak baru, ' + d.dilewati + ' dilewati (total ' + d.total + ')</div>';
    showStatus('✅','Impor Google Sukses', d.baru + ' kontak baru');
    loadKontak();
  } catch (e) { el.innerHTML = '<div style="color:#f87171">Error: ' + e.message + '</div>'; showStatus('❌','Error',e.message); }
}
async function putusGoogle() {
  if (!confirm('Putuskan koneksi Google? Token akan dihapus.')) return;
  await fetch('/admin/api/google/putus', {method:'POST'});
  showStatus('✅','Google Diputus','Token dihapus');
  muatStatusGoogle();
}

// ===== Impor Cerdas (AI) =====
async function imporAI() {
  const teks = (document.getElementById('ai-teks')?.value || '').trim();
  const file = document.getElementById('ai-foto')?.files?.[0];
  const hasilEl = document.getElementById('ai-hasil');
  if (!teks && !file) { showStatus('❌', 'Kosong', 'Isi teks atau pilih foto dulu'); return; }
  let gambarBase64 = '', mime = 'image/jpeg';
  if (file) {
    if (file.size > 20 * 1024 * 1024) { showStatus('❌', 'Foto Terlalu Besar', 'Maksimal 20MB'); return; }
    gambarBase64 = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1]);
      r.onerror = reject;
      r.readAsDataURL(file);
    });
    mime = file.type || 'image/jpeg';
  }
  hasilEl.innerHTML = '<div style="color:#bfe3d8">⏳ AI sedang membaca & mengekstrak kontak...</div>';
  showStatus('⏳', 'Memproses dengan AI...', 'AI membaca sumber & mengekstrak kontak');
  try {
    const res = await fetch('/admin/api/impor/ai', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({teks, gambarBase64, mime})});
    const data = await res.json();
    if (data.error) { hasilEl.innerHTML = '<div style="color:#f87171">Gagal: ' + data.error + '</div>'; showStatus('❌','Impor AI Gagal',data.error); return; }
    const pratinjau = (data.pratinjau || []).map(c => '<div style="font-size:12px;color:#bfe3d8">• ' + (c.nama || '-') + ' | ' + c.id + ' | ' + (c.kode || '-') + '</div>').join('');
    hasilEl.innerHTML = '<div style="color:#14b87a;font-weight:600">✅ Selesai: ' + data.baru + ' kontak baru, ' + data.dilewati + ' dilewati (total hasil AI: ' + data.total + ')</div>' + pratinjau;
    showStatus('✅','Impor AI Sukses', data.baru + ' kontak baru ditambahkan');
    loadKontak();
  } catch (e) { hasilEl.innerHTML = '<div style="color:#f87171">Error: ' + e.message + '</div>'; showStatus('❌','Error',e.message); }
}

// ===== Peringatan Bahaya =====
function gantiTemplateBahaya() {
  const id = document.getElementById('bahaya-template').value;
  const tpl = ${JSON.stringify(TEMPLATE_BAHAYA)}.find(t => t.id === id);
  const teks = document.getElementById('bahaya-teks');
  teks.value = tpl ? tpl.teks : '';
  teks.readOnly = (id !== 'kustom');
  hitungKarakterBahaya();
}
function hitungKarakterBahaya() {
  const t = document.getElementById('bahaya-teks');
  document.getElementById('bahaya-hitung').textContent = '(' + t.value.length + '/1500)';
}
function gantiTargetBahaya() {
  const v = document.getElementById('bahaya-target').value;
  document.getElementById('bahaya-kategori-wrap').style.display = (v === 'kategori') ? 'block' : 'none';
  document.getElementById('bahaya-grup-wrap').style.display = (v === 'grup') ? 'block' : 'none';
  document.getElementById('bahaya-orang-wrap').style.display = (v === 'orang') ? 'block' : 'none';
  if (v === 'grup') muatGrupKeBahaya();
  if (v === 'orang') muatOrangKeBahaya();
  if (v === 'kategori') muatKategoriKeBahaya();
}
async function muatKategoriKeBahaya() {
  const list = document.getElementById('bahaya-kategori-list');
  if (!list) return;
  const kode = document.getElementById('bahaya-kategori').value;
  list.innerHTML = '<div style="color:#bfe3d8;font-size:13px">⏳ Mengambil kontak kategori...</div>';
  try {
    const res = await fetch('/admin/api/kontak?kode=' + encodeURIComponent(kode));
    if (!res.ok) { list.innerHTML = '<div style="color:#f87171">Gagal: sesi mungkin berakhir. Refresh halaman (Ctrl+F5) lalu login ulang.</div>'; return; }
    const data = await res.json();
    if (!Array.isArray(data)) { list.innerHTML = '<div style="color:#f87171">Gagal: ' + (data && data.error ? data.error : 'respons tidak valid') + '</div>'; return; }
    const orang = data.filter(c => c.channel === 'whatsapp');
    list.innerHTML = orang.map(c => \`<label style="display:flex;gap:8px;padding:5px;border-bottom:1px solid #123;cursor:pointer"><input type="checkbox" class="bahaya-kategori-cb" value="\${c.channel}:\${c.id}"><span style="flex:1;color:\${c.tidakAktif ? '#f39c12' : 'inherit'}">\${c.nama || c.id}\${c.tidakAktif ? ' ⚠️' : ''}</span><span style="color:#14b87a;font-size:12px">\${c.id}</span></label>\`).join('') || '<div style="color:#bfe3d8">Tidak ada kontak di kategori ini.</div>';
    const semua = document.getElementById('bahaya-kategori-semua');
    if (semua) semua.checked = false;
  } catch (e) { list.innerHTML = '<div style="color:#f87171">Gagal: ' + e.message + '</div>'; }
}
function toggleKategoriSemua(cb) {
  document.querySelectorAll('.bahaya-kategori-cb').forEach(x => { x.checked = cb.checked; });
}
async function muatGrupKeBahaya() {
  const list = document.getElementById('bahaya-grup-list');
  if (!list) return;
  list.innerHTML = '<div style="color:#bfe3d8;font-size:13px">⏳ Mengambil grup...</div>';
  try {
    const res = await fetch('/admin/api/grup/refresh', {method:'POST'});
    const data = await res.json();
    if (data.error) { list.innerHTML = '<div style="color:#f87171">' + data.error + '</div>'; return; }
    list.innerHTML = data.groups.map(g => \`<label style="display:flex;gap:8px;padding:5px;border-bottom:1px solid #123;cursor:pointer"><input type="checkbox" value="\${g.id}"><span style="flex:1">\${g.subject}</span><span style="color:#14b87a;font-size:12px">\${g.participants}</span></label>\`).join('') || '<div style="color:#bfe3d8">Tidak ada grup.</div>';
  } catch (e) { list.innerHTML = '<div style="color:#f87171">Gagal: ' + e.message + '</div>'; }
}
async function muatOrangKeBahaya() {
  const list = document.getElementById('bahaya-orang-list');
  if (!list) return;
  list.innerHTML = '<div style="color:#bfe3d8;font-size:13px">⏳ Mengambil kontak...</div>';
  try {
    const res = await fetch('/admin/api/kontak');
    if (!res.ok) { list.innerHTML = '<div style="color:#f87171">Gagal: sesi mungkin berakhir. Refresh halaman (Ctrl+F5) lalu login ulang.</div>'; return; }
    const data = await res.json();
    if (!Array.isArray(data)) { list.innerHTML = '<div style="color:#f87171">Gagal: ' + (data && data.error ? data.error : 'respons tidak valid') + '</div>'; return; }
    const orang = data.filter(c => c.izin !== false && !c.berhenti);
    list.innerHTML = orang.map(c => \`<label style="display:flex;gap:8px;padding:5px;border-bottom:1px solid #123;cursor:pointer"><input type="checkbox" value="\${c.channel}:\${c.id}"><span style="flex:1">\${c.nama || c.id}</span><span style="color:#14b87a;font-size:12px">\${c.channel === 'whatsapp' ? 'WA' : 'TG'}</span></label>\`).join('') || '<div style="color:#bfe3d8">Tidak ada kontak.</div>';
  } catch (e) { list.innerHTML = '<div style="color:#f87171">Gagal: ' + e.message + '</div>'; }
}
async function kirimBahaya() {
  const teks = document.getElementById('bahaya-teks').value.trim();
  if (!teks) { showStatus('❌', 'Pesan Kosong', 'Isi pesan terlebih dahulu'); return; }
  if (teks.length > 1500) { showStatus('❌', 'Terlalu Panjang', 'Maksimal 1500 karakter'); return; }
  const target = document.getElementById('bahaya-target').value;
  const body = { teks, target };
  if (target === 'kategori') {
    body.kategori = document.getElementById('bahaya-kategori').value;
    body.contactIds = [...document.querySelectorAll('.bahaya-kategori-cb:checked')].map(cb => cb.value);
    if (!body.contactIds.length) { showStatus('❌', 'Belum Ada Kontak', 'Centang minimal satu kontak (atau "Centang semua")'); return; }
  }
  if (target === 'grup') {
    body.grupIds = [...document.querySelectorAll('#bahaya-grup-list input:checked')].map(cb => cb.value);
    if (!body.grupIds.length) { showStatus('❌', 'Belum Ada Grup', 'Centang minimal satu grup'); return; }
  }
  if (target === 'orang') {
    body.contactIds = [...document.querySelectorAll('#bahaya-orang-list input:checked')].map(cb => cb.value);
    if (!body.contactIds.length) { showStatus('❌', 'Belum Ada Orang', 'Centang minimal satu orang'); return; }
  }
  if (!confirm('KIRIM PERINGATAN BAHAYA ini sekarang?')) return;
  showStatus('⏳', 'Menambah ke Antrian...', 'Peringatan akan dikirim otomatis bertahap (jeda 30 dtk)');
  try {
    const res = await fetch('/admin/api/bahaya/kirim', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
    const data = await res.json();
    if (data.error) { showStatus('❌','Gagal', data.error); return; }
    showStatus('✅', 'Peringatan Masuk Antrian', data.queued + ' pesan dijadwalkan, diproses otomatis');
  } catch (e) { showStatus('❌', 'Error', e.message); }
}

// Action functions
async function kirimTagihan(id) {
  if (!confirm('Kirim tagihan ini sekarang?')) return;
  showStatus('⏳', 'Menambah ke Antrian...', 'Pesan akan dikirim otomatis bertahap (jeda 30 dtk)');
  const res = await fetch('/admin/api/tagihan/kirim', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id})});
  const data = await res.json();
  if (data.error) { showStatus('❌','Gagal', data.error); return; }
  showStatus('✅', 'Masuk Antrian', data.queued + ' pesan dijadwalkan, diproses otomatis');
  loadTagihan();
}

async function hapusTagihan(id) {
  if (!confirm('Hapus tagihan ini?')) return;
  await fetch('/admin/api/tagihan', {method:'DELETE', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id})});
  showStatus('✅', 'Tagihan Dihapus', 'Data tagihan berhasil dihapus');
  loadTagihan();
}

async function hapusJadwal(id) {
  if (!confirm('Hapus jadwal ini?')) return;
  await fetch('/admin/api/jadwal', {method:'DELETE', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id})});
  showStatus('✅', 'Jadwal Dihapus', 'Data jadwal berhasil dihapus');
  loadJadwal();
}

async function hapusKirim(id) {
  if (!confirm('Hapus pengiriman ini?')) return;
  await fetch('/admin/api/kirim', {method:'DELETE', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id})});
  showStatus('✅', 'Pengiriman Dihapus', 'Data pengiriman berhasil dihapus');
  loadKirim();
}

async function eksekusiKirim(id) {
  if (!confirm('Eksekusi pengiriman ini sekarang?')) return;
  showStatus('⏳', 'Menambah ke Antrian...', 'Pesan akan dikirim otomatis bertahap (jeda 30 dtk)');
  const res = await fetch('/admin/api/kirim/eksekusi', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id})});
  const data = await res.json();
  if (data.error) { showStatus('❌','Gagal', data.error); return; }
  showStatus('✅', 'Masuk Antrian', data.queued + ' pesan dijadwalkan, diproses otomatis');
  loadKirim();
}

async function hapusKontak(channel, id) {
  if (!confirm('Hapus kontak ini?')) return;
  await fetch('/admin/api/kontak', {method:'DELETE', headers:{'Content-Type':'application/json'}, body:JSON.stringify({channel, id})});
  showStatus('✅', 'Kontak Dihapus', 'Kontak berhasil dihapus/nonaktif');
  loadKontak();
}

function editKontak(channel, id) { showStatus('ℹ️', 'Edit Kontak', channel + ':' + id); }
function editJadwal(id) { showStatus('ℹ️', 'Edit Jadwal', id); }
function refreshGrupWA() { showStatus('⏳', 'Mengambil Grup WA...', 'Memanggil sock.groupFetchAllParticipating()'); loadGrup(); }
function pilihGrup(id, subject) { showStatus('✅', 'Grup Dipilih', subject); }

// Form handlers
document.addEventListener('DOMContentLoaded', () => {
  loadKontak();
  if (typeof gantiTemplateBahaya === 'function') gantiTemplateBahaya();
  if (typeof muatStatusGoogle === 'function') muatStatusGoogle();
  muatStatusAntrean();
  setInterval(muatStatusAntrean, 5000);
  const formImpor = document.getElementById('form-impor-teks');
  if (formImpor) formImpor.addEventListener('submit', async (e) => {
    e.preventDefault();
    const csvTeks = e.target.csvTeks.value;
    const res = await fetch('/admin/api/impor/teks', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({csvTeks})});
    const data = await res.json();
    document.getElementById('hasil-impor-teks').innerHTML = '<div class="alert alert-success">Impor berhasil: ' + data.imported + ' kontak</div>';
    loadKontak();
  });
  const formJadwal = document.getElementById('form-impor-jadwal-teks');
  if (formJadwal) formJadwal.addEventListener('submit', async (e) => {
    e.preventDefault();
    const csvTeks = e.target.csvTeks.value;
    const res = await fetch('/admin/api/impor/jadwal-teks', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({csvTeks})});
    const data = await res.json();
    document.getElementById('hasil-impor-jadwal-teks').innerHTML = '<div class="alert alert-success">Impor berhasil: ' + data.imported + ' jadwal</div>';
    loadJadwal();
  });
});
</script>
</head>
<body>
<div class="container">
  <header>
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
      <h1 style="margin:0">${judul}</h1>
      <nav style="display:flex;gap:12px;font-size:14px;flex-wrap:wrap">
        <a href="/admin" style="color:#14b87a;text-decoration:none">Dashboard</a>
        <a href="/admin/profil" style="color:#14b87a;text-decoration:none">Profil</a>
        <a href="/admin/log" style="color:#14b87a;text-decoration:none">Log</a>
        <a href="/admin/panduan" style="color:#14b87a;text-decoration:none">Panduan</a>
        <a href="/admin/logout" style="color:#f87171;text-decoration:none">Keluar</a>
      </nav>
    </div>
  </header>
  ${isi}
</div>
</body></html>`;

function cekAdminLogin(req) {
  const token = req.cookies?.admin_session || "";
  return auth.userDariSesi(token);
}

function requireAdmin(req, res, next) {
  const username = cekAdminLogin(req);
  if (!username) {
    if (req.path.startsWith("/admin/api")) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    return res.redirect("/admin/login");
  }
  req.adminUser = username;
  next();
}

export function mulaiServer({ siapKirim, gambarQrTerkini, mode = "primary" }) {
  const app = express();
  app.use(express.json({ limit: "30mb" }));
  app.use(express.urlencoded({ extended: true, limit: "30mb" }));

  // Pemicu backup awan langsung (Hugging Face) setelah perubahan data penting,
  // supaya data tidak hilang bila server restart sebelum backup periodik 15 menit.
  const cadangSekarang = async () => {
    try {
      const { cadangkan } = await import("./simpan-awan.js");
      await cadangkan({ paksa: true, onLog: (m) => console.log(m) });
    } catch (e) {
      console.warn("[awan] backup langsung gagal:", e.message);
    }
  };

  // Simple cookie parser for admin login
  app.use((req, res, next) => {
    req.cookies = {};
    const cookieHeader = req.headers.cookie || "";
    cookieHeader.split(";").forEach(c => {
      const [k, ...v] = c.trim().split("=");
      if (k) req.cookies[k] = decodeURIComponent(v.join("="));
    });
    next();
  });

  const rahasia = () => process.env.SYNC_SECRET || process.env.TELEGRAM_BOT_TOKEN || "";

  // Halaman utama: QR besar (auto refresh 5 detik) atau status tersambung.
  app.get("/", async (req, res) => {
    try {
      const qr = await gambarQrTerkini();
      if (siapKirim()) {
        return res.type("html").send(
          halaman(
            "WhatsApp tersambung",
            `<h1>WhatsApp sudah tersambung ✅</h1>
             <p class="ok">Terhubung</p>
             <p>Layanan PSB sudah siap menerima pesan. Halaman ini boleh ditutup.</p>
             <p><small>Mode server: <code>${mode}</code></small></p>`
          )
        );
      }
      if (!qr) {
        return res.type("html").send(
          halaman(
            "Menunggu QR",
            `<h1>Menunggu QR WhatsApp</h1>
             <p class="tunggu">QR belum tersedia</p>
             <p>Halaman ini menyegarkan diri sendiri setiap 5 detik. Pastikan <code>WA_GRATIS=ya</code>.</p>`
          )
        );
      }
      const dataUrl = await QRCode.toDataURL(qr, { width: 700, margin: 2, errorCorrectionLevel: "M" });
      return res.type("html").send(
        halaman(
          "Tautkan WhatsApp PSB",
          `<h1>Tautkan WhatsApp Pondok Pesantren Nurul Abror</h1>
           <img src="${dataUrl}" alt="QR WhatsApp">
           <p>Buka WhatsApp 08170171071 &gt; <b>Perangkat Tertaut</b> &gt; <b>Tautkan Perangkat</b> &gt; pindai QR di atas.</p>
           <p><small>QR berganti sekitar 20-60 detik sekali; halaman ini otomatis menyegarkan diri.</small></p>
           <script>setTimeout(function(){ location.reload(); }, 5000);</script>`
        )
      );
    } catch (e) {
      res.status(500).type("html").send(halaman("Gagal", `<h1>Gagal menyiapkan halaman</h1><p>${e.message}</p>`));
    }
  });

  app.get("/qr.png", async (_req, res) => {
    try {
      const qr = await gambarQrTerkini();
      if (!qr) return res.status(404).json({ status: "belum-ada" });
      res.type("png").send(qr);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      waConnected: Boolean(siapKirim()),
      mode,
      uptime: Math.round(process.uptime()),
      waktu: new Date().toISOString(),
    });
  });

  // ======================= ADMIN DASHBOARD =======================
  
  // Login page
  app.get("/admin/login", (req, res) => {
    if (cekAdminLogin(req)) return res.redirect("/admin");
    const error = req.query.error ? "Username atau password salah." : "";
    res.type("html").send(halamanAdmin("Login Admin PSB", `
      <div class="login-form">
        <h2>🔐 Panel Admin PSB</h2>
        ${error ? `<div class="alert alert-error">${error}</div>` : ""}
        <form method="POST" action="/admin/login">
          <div class="form-group">
            <label>Username</label>
            <input type="text" name="username" placeholder="abror / bima / sela" required autocomplete="username">
          </div>
          <div class="form-group">
            <label>Password</label>
            <input type="password" name="password" placeholder="Password admin" required autocomplete="current-password">
          </div>
          <button type="submit" style="width:100%">Masuk</button>
        </form>
        <p style="margin-top:16px;font-size:12px;color:#7f8c8d;text-align:center">
          Gunakan akun admin yang telah diberikan.
        </p>
      </div>
    `));
  });

  app.post("/admin/login", (req, res) => {
    const { username = "", password = "" } = req.body || {};
    const u = auth.verifikasiLogin(username.trim(), password);
    if (u) {
      const token = auth.buatSesi(u.username);
      auth.tambahLog(u.username, "login", req.ip || req.get("x-forwarded-for") || "");
      res.cookie("admin_session", token, { httpOnly: true, sameSite: "lax", maxAge: 7 * 24 * 3600000 });
      return res.redirect("/admin");
    }
    auth.tambahLog(username.trim() || "(kosong)", "login-gagal", req.ip || "");
    res.redirect("/admin/login?error=1");
  });

  app.get("/admin/logout", (req, res) => {
    const username = cekAdminLogin(req);
    const token = req.cookies?.admin_session || "";
    if (username) auth.tambahLog(username, "logout", req.ip || "");
    auth.hapusSesi(token);
    res.clearCookie("admin_session");
    res.redirect("/admin/login");
  });

  // Halaman profil admin (ganti password)
  app.get("/admin/profil", requireAdmin, (req, res) => {
    const users = auth.daftarUser();
    const saya = users.find((u) => u.username === req.adminUser);
    res.type("html").send(halamanAdmin("Profil Admin", `
      <h2 style="margin:0 0 16px">👤 Profil Admin</h2>
      <div style="background:#08221d;border:1px solid #1f6b5c;border-radius:8px;padding:16px;margin-bottom:20px">
        <p style="margin:0 0 6px">Username: <strong>${saya?.username || req.adminUser}</strong></p>
        <p style="margin:0">Nama: <strong>${saya?.name || "-"}</strong></p>
      </div>
      <h3 style="margin:0 0 12px">Ganti Password</h3>
      <form id="form-ganti-password" style="max-width:420px">
        <div class="form-group"><label>Password Lama</label><input type="password" name="lama" required autocomplete="current-password"></div>
        <div class="form-group"><label>Password Baru (min 8 karakter)</label><input type="password" name="baru" required autocomplete="new-password"></div>
        <div class="form-group"><label>Ulangi Password Baru</label><input type="password" name="ulang" required autocomplete="new-password"></div>
        <button type="submit">Simpan Password</button>
      </form>
      <div id="profil-hasil" style="margin-top:12px"></div>
      <script>
        document.getElementById('form-ganti-password').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const el = document.getElementById('profil-hasil');
          if (fd.get('baru') !== fd.get('ulang')) { el.innerHTML = '<div style="color:#f87171">Konfirmasi password tidak cocok</div>'; return; }
          if (fd.get('baru').length < 8) { el.innerHTML = '<div style="color:#f87171">Password baru minimal 8 karakter</div>'; return; }
          const res = await fetch('/admin/api/profil/password', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({lama:fd.get('lama'), baru:fd.get('baru')})});
          const d = await res.json();
          el.innerHTML = d.error ? ('<div style="color:#f87171">' + d.error + '</div>') : '<div style="color:#14b87a">✅ Password berhasil diubah</div>';
          if (!d.error) e.target.reset();
        });
      </script>
    `));
  });

  app.post("/admin/api/profil/password", requireAdmin, (req, res) => {
    const { lama = "", baru = "" } = req.body || {};
    if (!auth.verifikasiPassword(req.adminUser, lama)) return res.status(400).json({ error: "Password lama salah" });
    if (baru.length < 8) return res.status(400).json({ error: "Password baru minimal 8 karakter" });
    auth.gantiPassword(req.adminUser, baru);
    auth.tambahLog(req.adminUser, "ganti-password", req.ip || "");
    res.json({ success: true });
  });

  // Halaman log aktivitas admin
  app.get("/admin/log", requireAdmin, (req, res) => {
    const logs = auth.daftarLog(100);
    const baris = logs.map((l) => `<tr><td>${new Date(l.waktu).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })}</td><td>${l.username}</td><td>${l.aksi}</td><td>${l.ip || "-"}</td></tr>`).join("");
    res.type("html").send(halamanAdmin("Log Aktivitas Admin", `
      <h2 style="margin:0 0 16px">📋 Log Aktivitas Admin (100 terakhir)</h2>
      <div style="overflow-x:auto">
        <table>
          <thead><tr><th>Waktu (WIB)</th><th>Username</th><th>Aksi</th><th>IP</th></tr></thead>
          <tbody>${baris || '<tr><td colspan="4">Belum ada aktivitas</td></tr>'}</tbody>
        </table>
      </div>
    `));
  });

  // Halaman Ketentuan & Cara Kerja Pengiriman (anti-ban WhatsApp)
  app.get("/admin/panduan", requireAdmin, (req, res) => {
    res.type("html").send(halamanAdmin("Ketentuan & Cara Kerja", `
      <h2 style="margin:0 0 16px">📖 Ketentuan & Cara Kerja Pengiriman Pesan</h2>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
        <div style="background:#08221d;border:1px solid #1f6b5c;border-radius:8px;padding:16px">
          <h3 style="margin:0 0 10px;color:#14b87a">✅ Yang Dilakukan Bot (Anti-Ban)</h3>
          <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.8;color:#d1e7dd">
            <li>Jeda acak <strong>25–55 detik</strong> antar pesan (meniru manusia).</li>
            <li>Istirahat <strong>12 menit</strong> setiap 15 pesan.</li>
            <li>Batas maksimal <strong>100 pesan/hari</strong>.</li>
            <li>Simulasi mengetik (<em>composing</em>) sebelum kirim.</li>
            <li>Hanya kirim ke kontak yang <strong>izin=true</strong> & tidak berhenti.</li>
            <li>Pesan personal (menyapa nama) agar tidak terdeteksi spam.</li>
          </ul>
        </div>
        <div style="background:#2a0d0d;border:1px solid #b91c1c;border-radius:8px;padding:16px">
          <h3 style="margin:0 0 10px;color:#f87171">⛔ Dilarang (Penyebab Ban)</h3>
          <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.8;color:#fecaca">
            <li>Kirim pesan sama ke banyak orang dalam waktu singkat.</li>
            <li>Kirim ke nomor yang tidak pernah mendaftar / asal tebak.</li>
            <li>Pakai nomor baru (baru daftar) untuk broadcast massal.</li>
            <li>Mengandung link/tautan mencurigakan berulang.</li>
            <li>Melanggar batas 100/hari atau mengubah jeda jadi terlalu cepat.</li>
          </ul>
        </div>
        <div style="background:#0a1f2e;border:1px solid #1e6b8c;border-radius:8px;padding:16px">
          <h3 style="margin:0 0 10px;color:#38bdf8">⚙️ Alur Pengiriman</h3>
          <ol style="margin:0;padding-left:18px;font-size:13px;line-height:1.8;color:#bfe3d8">
            <li>Admin membuat pesan (Broadcast/Tagihan/Jadwal/Bahaya).</li>
            <li>Sistem memfilter kontak berizin & tidak berhenti.</li>
            <li>Pesan dikirim satu per satu dengan jeda & simulasi mengetik.</li>
            <li>Setiap 15 pesan, sistem beristirahat 12 menit.</li>
            <li>Notifikasi hasil (sukses/gagal) dikirim ke Telegram & WA admin.</li>
          </ol>
        </div>
        <div style="background:#1a2e0a;border:1px solid #4a8c1e;border-radius:8px;padding:16px">
          <h3 style="margin:0 0 10px;color:#a3e635">💡 Tips Aman</h3>
          <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.8;color:#ecfccb">
            <li>Gunakan nomor lama yang sudah "matang" (bukan nomor baru).</li>
            <li>Jaga rasio: jangan 100% broadcast, sesekali balas chat masuk.</li>
            <li>Hindari kata promosi berlebihan & tautan pendek.</li>
            <li>Pantau notifikasi; bila ada peringatan, hentikan sementara.</li>
          </ul>
        </div>
      </div>
    `));
  });

  // Main admin dashboard
  app.get("/admin", requireAdmin, (req, res) => {
    const r = db.ringkasan();
    res.type("html").send(halamanAdmin("Dashboard Admin PSB", `
      <div class="stats-row">
        <div class="stat-box"><div class="num">${r.total}</div><div class="label">Total Kontak</div></div>
        <div class="stat-box"><div class="num">${r.telegram}</div><div class="label">Telegram</div></div>
        <div class="stat-box"><div class="num">${r.whatsapp}</div><div class="label">WhatsApp</div></div>
        <div class="stat-box"><div class="num">${r.aktif7hari}</div><div class="label">Aktif 7 Hari</div></div>
        <div class="stat-box"><div class="num">${r.berhenti}</div><div class="label">Berhenti</div></div>
        <div class="stat-box"><div class="num">${r.leads.length}</div><div class="label">Calon Pendaftar</div></div>
        <div class="stat-box" style="border-color:#14b87a"><div class="num" id="stat-terkirim">0</div><div class="label">✅ Pesan Terkirim</div></div>
        <div class="stat-box"><div class="num" id="stat-antrean">0</div><div class="label">⏳ Dalam Antrian</div></div>
      </div>
      
      <div class="tabs">
        <button class="tab active" onclick="showTab('kontak')">👥 Kontak</button>
        <button class="tab" onclick="showTab('tagihan')">💰 Tagihan & Pengumuman</button>
        <button class="tab" onclick="showTab('jadwal')">📅 Jadwal Mengajar</button>
        <button class="tab" onclick="showTab('kirim')">📤 Kirim Terjadwal</button>
        <button class="tab" onclick="showTab('grup')">👥 Grup WA</button>
        <button class="tab" onclick="showTab('impor')">📥 Impor CSV</button>
        <button class="tab" onclick="showTab('bahaya')">🚨 Peringatan Bahaya</button>
        <button class="tab" onclick="showTab('tarik')">↩️ Tarik Pesan</button>
      </div>

      <!-- STATUS BAR -->
      <div id="status-bar" style="margin-bottom:16px;padding:12px;background:#08221d;border:1px solid #1f6b5c;border-radius:8px;display:none">
        <div style="display:flex;align-items:center;gap:8px">
          <span id="status-icon" style="font-size:18px">ℹ️</span>
          <div>
            <div id="status-title" style="font-weight:600;color:#14b87a">-</div>
            <div id="status-detail" style="font-size:12px;color:#bfe3d8">-</div>
          </div>
          <button onclick="document.getElementById('status-bar').style.display='none'" style="margin-left:auto;background:none;border:none;color:#bfe3d8;cursor:pointer">×</button>
        </div>
      </div>

      <!-- TOAST NOTIFIKASI -->
      <div id="toast-wrap"></div>

      <!-- TAB KONTAK -->
      <div id="panel-kontak" class="panel active">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:8px">
          <h3 style="margin:0">Daftar Kontak</h3>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <input type="text" id="cari-kontak" placeholder="Cari nama (awal/akhir) atau 3+ digit nomor di mana saja" oninput="debounceCari()" style="padding:6px;min-width:220px">
            <select id="filter-kategori" onchange="loadKontak()" style="padding:6px">
              <option value="">Semua Kategori</option>
              <option value="__kosong__">Belum Berkategori</option>
              <option value="WALI_SANTRI">WALI_SANTRI</option>
              <option value="CALON_SANTRI">CALON_SANTRI</option>
              <option value="GURU">GURU</option>
              <option value="ALUMNI">ALUMNI</option>
              <option value="DONATUR">DONATUR</option>
            </select>
            <button onclick="bukaModalTambahKontak()">+ Tambah Kontak</button>
            <button type="button" class="secondary" onclick="pulihkanKontak()">♻️ Pulihkan Terhapus</button>
          </div>
        </div>
        <div id="bulk-bar" style="display:none;background:#08221d;border:1px solid #1f6b5c;border-radius:8px;padding:10px;margin-bottom:12px;align-items:center;gap:8px;flex-wrap:wrap">
          <span id="bulk-count" style="font-size:13px;color:#bfe3d8">0 dipilih</span>
          <select id="bulk-kategori" style="padding:6px">
            <option value="WALI_SANTRI">WALI_SANTRI</option>
            <option value="CALON_SANTRI">CALON_SANTRI</option>
            <option value="GURU">GURU</option>
            <option value="ALUMNI">ALUMNI</option>
            <option value="DONATUR">DONATUR</option>
            <option value="">-- Kosongkan --</option>
          </select>
          <button type="button" onclick="terapkanMassal()">✅ Terapkan ke Terpilih</button>
        </div>
        <div style="background:#0a1f2e;border:1px solid #1e6b8c;border-radius:8px;padding:12px;margin-bottom:16px">
          <div style="font-size:13px;color:#bfe3d8;margin-bottom:8px">
            🤖 <strong>Kelompokkan otomatis dengan AI</strong> — <span id="klasifikasi-sisa">-</span>
          </div>
          <div class="form-group" style="margin-bottom:8px">
            <label>Aturan Pengelompokan (tulis sendiri dengan bahasa Anda — AI mengikuti persis, tidak menebak)</label>
            <textarea id="aturan-kategori" class="textarea-rows" placeholder="Tulis aturan Anda sendiri, bebas. Contoh gaya:&#10;Kalau nama mengandung kata ustadz atau guru, masukkan GURU.&#10;Kalau ada kata wali atau orang tua, masukkan WALI_SANTRI.&#10;dst. Boleh bahasa sendiri, tidak harus format tertentu."></textarea>
          </div>
          <div style="display:flex;gap:8px">
            <button type="button" class="secondary" onclick="simpanAturan()">💾 Simpan Aturan</button>
            <button type="button" onclick="klasifikasiAI()">🤖 Mulai Klasifikasi AI</button>
          </div>
        </div>
        <div style="overflow-x:auto">
          <table id="tabel-kontak">
            <thead><tr><th><input type="checkbox" id="pilih-semua" onchange="toggleSemua(this)"></th><th>Nama</th><th>Nomor/ID</th><th>Channel</th><th>Kategori</th><th>Keterangan</th><th>Izin</th><th>Berhenti</th><th>Aksi</th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
      </div>

      <!-- TAB TAGIHAN & PENGUMUMAN -->
      <div id="panel-tagihan" class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
          <h3 style="margin:0">Tagihan & Pengumuman Wali Santri</h3>
          <button onclick="bukaModalTambahTagihan()">+ Buat Tagihan/Pengumuman</button>
        </div>
        <div style="margin-bottom:16px;padding:12px;background:#08221d;border:1px solid #1f6b5c;border-radius:8px;font-size:13px;color:#bfe3d8">
          <strong>Variabel yang tersedia:</strong> <code>{nama}</code> → nama wali santri, <code>{keterangan}</code> → rincian nominal/iuran dari database kontak
        </div>
        <div id="daftar-tagihan"></div>
      </div>

      <!-- TAB JADWAL MENGAJAR -->
      <div id="panel-jadwal" class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
          <h3 style="margin:0">Jadwal Mengajar & Pengingat Guru</h3>
          <button onclick="bukaModalTambahJadwal()">+ Tambah Jadwal</button>
        </div>
        <div style="margin-bottom:16px;padding:12px;background:#08221d;border:1px solid #1f6b5c;border-radius:8px;font-size:13px;color:#bfe3d8">
          <strong>Auto-Reminder:</strong> 30 menit sebelum jam mengajar (WA/Telegram) + Rekap pagi pukul 06:30 WIB
        </div>
        <div style="overflow-x:auto">
          <table id="tabel-jadwal">
            <thead><tr><th>Hari</th><th>Jam</th><th>Mata Pelajaran/Kitab</th><th>Kelas</th><th>Nama Guru</th><th>Nomor WA</th><th>Aktif</th><th>Aksi</th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
      </div>

      <!-- TAB KIRIM TERJADWAL -->
      <div id="panel-kirim" class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
          <h3 style="margin:0">Pengiriman Terjadwal</h3>
          <button onclick="bukaModalTambahKirim()">+ Buat Pengiriman</button>
        </div>
        <div style="background:#08221d;border:1px solid #1f6b5c;border-radius:8px;padding:12px;margin-bottom:16px;font-size:13px;color:#bfe3d8">
          📬 <strong>Antrian:</strong> <span id="antrian-info">memuat...</span>
          <div style="margin-top:4px;font-size:12px;color:#7f8c8d">Antrian berjalan otomatis: jeda 30 detik/pesan, istirahat 15 menit tiap 15 pesan, tanpa batas 100 — semua tujuan tetap terkirim.</div>
          <div style="margin-top:8px"><button type="button" class="secondary" onclick="muatGagal()">🔍 Lihat Daftar Gagal</button> <button type="button" class="danger" style="background:#b91c1c" onclick="batalkanAntrian()">⛔ Batalkan Belum Terkirim</button></div>
          <div id="daftar-gagal" style="margin-top:8px"></div>
        </div>
        <div style="overflow-x:auto">
          <table id="tabel-kirim">
            <thead><tr><th>Judul</th><th>Target</th><th>Waktu</th><th>Brosur</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
      </div>

      <!-- TAB GRUP WA -->
      <div id="panel-grup" class="panel">
        <div style="margin-bottom:16px;padding:12px;background:#08221d;border:1px solid #1f6b5c;border-radius:8px">
          <h4 style="margin:0 0 12px;color:#14b87a">📱 Grup WhatsApp</h4>
          <button onclick="refreshGrupWA()" style="margin-right:8px">🔄 Ambil Daftar Grup</button>
          <span id="grup-status" style="color:#bfe3d8;font-size:13px"></span>
        </div>
        <div style="overflow-x:auto">
          <table id="tabel-grup">
            <thead><tr><th>Pilih</th><th>Nama Grup</th><th>ID Grup</th><th>Jumlah Anggota</th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
      </div>

      <!-- TAB IMPOR CSV -->
      <div id="panel-impor" class="panel">
        <h3 style="margin:0 0 16px">Impor Kontak Massal (CSV)</h3>

        <div style="background:#0a1f2e;border:1px solid #1e6b8c;border-radius:8px;padding:16px;margin-bottom:24px">
          <h4 style="margin:0 0 8px;color:#38bdf8">🤖 Impor Cerdas dengan AI (teks / foto)</h4>
          <p style="margin:0 0 12px;font-size:13px;color:#bfe3d8">
            Tempel teks bebas (mis. daftar nama & nomor) atau unggah <strong>foto</strong> (tangkapan layar/daftar kontak). AI akan membaca & mengubahnya jadi kontak otomatis. Kategori dikenali otomatis bila disebut.
          </p>
          <div class="form-group">
            <label>Teks Bebas (opsional jika pakai foto)</label>
            <textarea id="ai-teks" class="textarea-rows" placeholder="Contoh:&#10;Ahmad 081234567890 Wali Santri&#10;Siti 081234567891 calon santri&#10;Ust. Fathur WA 628111222333"></textarea>
          </div>
          <div class="form-group">
            <label>Foto (opsional jika pakai teks)</label>
            <input type="file" id="ai-foto" accept="image/*">
            <div id="ai-foto-info" style="font-size:12px;color:#bfe3d8;margin-top:4px"></div>
          </div>
          <button type="button" onclick="imporAI()">🤖 Proses dengan AI & Impor</button>
          <div id="ai-hasil" style="margin-top:12px"></div>
        </div>

        <div style="background:#0a2a1a;border:1px solid #1e8c4a;border-radius:8px;padding:16px;margin-bottom:24px">
          <h4 style="margin:0 0 8px;color:#4ade80">📇 Impor dari Google Contacts</h4>
          <p style="margin:0 0 12px;font-size:13px;color:#bfe3d8">
            Hubungkan akun Google Anda (izin baca kontak), lalu impor semua nomor dari Google Contacts. Butuh env <code>GOOGLE_CLIENT_ID</code> & <code>GOOGLE_CLIENT_SECRET</code> di Render.
          </p>
          <div id="google-status" style="font-size:13px;color:#bfe3d8;margin-bottom:10px">Memeriksa status koneksi Google...</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <a href="/admin/api/google/auth" id="google-connect-btn" class="button" style="background:#1e8c4a;text-decoration:none;padding:8px 14px;border-radius:6px;color:#fff;display:none">🔗 Hubungkan Google</a>
            <button type="button" id="google-import-btn" onclick="imporGoogle()" style="display:none">⬇️ Impor Sekarang</button>
            <button type="button" id="google-putus-btn" class="danger" onclick="putusGoogle()" style="display:none">Putuskan</button>
          </div>
          <div id="google-hasil" style="margin-top:12px"></div>
        </div>

        <div style="background:#08221d;border:1px solid #1f6b5c;border-radius:8px;padding:16px;margin-bottom:20px">
          <p style="margin:0 0 12px;font-size:13px;color:#bfe3d8">
            Format CSV: <code>nomor,nama,izin,kode,keterangan</code><br>
            <strong>kode:</strong> CALON_SANTRI | WALI_SANTRI | GURU | ALUMNI | DONATUR<br>
            <strong>izin:</strong> harus "ya" (wajib persetujuan)
          </p>
          <form id="form-impor" enctype="multipart/form-data">
            <div class="form-group">
              <label>File CSV</label>
              <input type="file" name="csv" accept=".csv" required>
            </div>
            <button type="submit">Impor Kontak</button>
          </form>
          <div id="hasil-impor" style="margin-top:16px"></div>
        </div>
        <h4 style="margin:16px 0 8px">Atau Paste CSV Kontak Langsung:</h4>
        <form id="form-impor-teks">
          <div class="form-group">
            <textarea name="csvTeks" class="textarea-rows" placeholder="nomor,nama,izin,kode,keterangan&#10;628123456789,Budi,ya,WALI_SANTRI,Iuran SPP Januari&#10;628123456788,Siti,ya,CALON_SANTRI,"></textarea>
          </div>
          <button type="submit">Impor Kontak dari Teks</button>
        </form>
        <div id="hasil-impor-teks" style="margin-top:16px"></div>

        <hr style="margin:24px 0;border-color:#1f6b5c">
        
        <h3 style="margin:0 0 16px">Impor Jadwal Mengajar (CSV)</h3>
        <div style="background:#08221d;border:1px solid #1f6b5c;border-radius:8px;padding:16px;margin-bottom:20px">
          <p style="margin:0 0 12px;font-size:13px;color:#bfe3d8">
            Format CSV: <code>hari,jam,mataPelajaran,kelas,namaGuru,nomorWA,aktif</code><br>
            <strong>hari:</strong> Senin/Selasa/Rabu/Kamis/Jumat/Sabtu/Minggu<br>
            <strong>jam:</strong> HH:MM (24 jam, contoh: 07:30)<br>
            <strong>nomorWA:</strong> format 62... (untuk reminder otomatis ke guru)<br>
            <strong>aktif:</strong> ya/tidak
          </p>
          <form id="form-impor-jadwal" enctype="multipart/form-data">
            <div class="form-group">
              <label>File CSV Jadwal</label>
              <input type="file" name="csv" accept=".csv" required>
            </div>
            <button type="submit">Impor Jadwal</button>
          </form>
          <div id="hasil-impor-jadwal" style="margin-top:16px"></div>
        </div>
        <h4 style="margin:16px 0 8px">Atau Paste CSV Jadwal Langsung:</h4>
        <form id="form-impor-jadwal-teks">
          <div class="form-group">
            <textarea name="csvTeks" class="textarea-rows" placeholder="hari,jam,mataPelajaran,kelas,namaGuru,nomorWA,aktif&#10;Senin,07:30,Tahfidz 1 Juz,Kelas 1A,Ustadz Ahmad,628123456789,ya&#10;Selasa,08:00,Kitab Kuning,Kelas 2A,Ustadzah Fatimah,628123456788,ya"></textarea>
          </div>
          <button type="submit">Impor Jadwal dari Teks</button>
        </form>
        <div id="hasil-impor-jadwal-teks" style="margin-top:16px"></div>
      </div>

      <!-- TAB PERINGATAN BAHAYA -->
      <div id="panel-bahaya" class="panel">
        <div style="margin-bottom:16px;padding:12px;background:#2a0d0d;border:1px solid #b91c1c;border-radius:8px;font-size:13px;color:#fecaca">
          <strong>🚨 Peringatan Bahaya / Kegawatdaruratan.</strong> Kirim 1 pesan cepat ke grup/orang/kategori tertentu. Pilih template (gempa, maling, dll) atau tulis sendiri maksimal 1500 karakter.
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
          <div>
            <div class="form-group">
              <label>Template Pesan</label>
              <select id="bahaya-template" onchange="gantiTemplateBahaya()">
                ${TEMPLATE_BAHAYA.map(t => `<option value="${t.id}">${t.nama}</option>`).join("")}
              </select>
            </div>
            <div class="form-group">
              <label>Isi Pesan <span id="bahaya-hitung" style="color:#bfe3d8;font-weight:400">(0/1500)</span></label>
              <textarea id="bahaya-teks" class="textarea-rows" maxlength="1500" oninput="hitungKarakterBahaya()" placeholder="Tulis pesan darurat maks 1500 karakter..."></textarea>
            </div>
            <div class="form-group">
              <label>Tujuan</label>
              <select id="bahaya-target" onchange="gantiTargetBahaya()">
                <option value="semua">Semua Kontak</option>
                <option value="kategori">Per Kategori</option>
                <option value="grup">Grup WA Tertentu</option>
                <option value="orang">Orang Tertentu</option>
              </select>
            </div>
            <div class="form-group" id="bahaya-kategori-wrap" style="display:none">
              <label>Kategori</label>
              <select id="bahaya-kategori" onchange="muatKategoriKeBahaya()">
                <option value="WALI_SANTRI">WALI_SANTRI</option><option value="GURU">GURU</option>
                <option value="CALON_SANTRI">CALON_SANTRI</option><option value="ALUMNI">ALUMNI</option><option value="DONATUR">DONATUR</option>
              </select>
              <div style="margin-top:8px;display:flex;align-items:center;gap:8px">
                <button type="button" class="secondary" onclick="muatKategoriKeBahaya()">🔄 Muat Kontak</button>
                <label style="display:flex;gap:6px;align-items:center;cursor:pointer;font-size:13px"><input type="checkbox" id="bahaya-kategori-semua" onchange="toggleKategoriSemua(this)"> Centang semua</label>
              </div>
              <div id="bahaya-kategori-list" style="margin-top:6px;max-height:180px;overflow-y:auto;border:1px solid #1f6b5c;border-radius:8px;padding:8px;background:#061a16"></div>
            </div>
            <div class="form-group" id="bahaya-grup-wrap" style="display:none">
              <label>Grup Tujuan (centang)</label>
              <div style="margin-bottom:6px"><button type="button" class="secondary" onclick="muatGrupKeBahaya()">🔄 Muat Grup</button></div>
              <div id="bahaya-grup-list" style="max-height:180px;overflow-y:auto;border:1px solid #1f6b5c;border-radius:8px;padding:8px;background:#061a16"></div>
            </div>
            <div class="form-group" id="bahaya-orang-wrap" style="display:none">
              <label>Orang Tujuan (centang)</label>
              <div style="margin-bottom:6px"><button type="button" class="secondary" onclick="muatOrangKeBahaya()">🔄 Muat Kontak</button></div>
              <div id="bahaya-orang-list" style="max-height:180px;overflow-y:auto;border:1px solid #1f6b5c;border-radius:8px;padding:8px;background:#061a16"></div>
            </div>
            <button type="button" class="danger" style="background:#b91c1c" onclick="kirimBahaya()">🚨 KIRIM SEKARANG</button>
          </div>
          <div>
            <div style="padding:12px;background:#08221d;border:1px solid #1f6b5c;border-radius:8px;font-size:13px;color:#bfe3d8">
              <strong>Cara kerja:</strong> Pilih template atau tulis sendiri (maks 1500 karakter), tentukan tujuan, lalu tebak "Kirim Sekarang". Pesan langsung dikirim ke tujuan terpilih dengan jeda anti-spam. Anda akan menerima notifikasi hasil (sukses/gagal) di Telegram & WA admin.
            </div>
          </div>
        </div>
      </div>

      <!-- PANEL TARIK PESAN -->
      <div id="panel-tarik" class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px">
          <h3 style="margin:0">↩️ Tarik Pesan (Recall)</h3>
          <div style="display:flex;gap:8px">
            <button type="button" class="secondary" onclick="muatTarik()">🔄 Muat Ulang</button>
            <button type="button" class="danger" style="background:#b91c1c" onclick="tarikSemua()">↩️ Tarik Semua + Maaf</button>
          </div>
        </div>
        <div style="padding:12px;background:#08221d;border:1px solid #1f6b5c;border-radius:8px;font-size:13px;color:#bfe3d8;margin-bottom:12px">
          Pilih pesan yang salah lalu tarik. Pesan akan ditarik <strong>bertahap</strong> (jeda anti-spam) dan otomatis mengirim ucapan maaf sopan. Cocok untuk koreksi pesan keliru.
        </div>
        <div id="daftar-tarik" style="max-height:420px;overflow-y:auto;border:1px solid #1f6b5c;border-radius:8px;padding:8px;background:#061a16"></div>
      </div>
    `));
  });

  // Admin API endpoints
  app.get("/admin/api/kontak", requireAdmin, (req, res) => {
    const { channel, kode, q } = req.query;
    let data = db.semua();
    if (channel) data = data.filter(c => c.channel === channel);
    if (kode === "__kosong__") data = data.filter(c => !c.kode);
    else if (kode) data = data.filter(c => c.kode === kode);
    const s = String(q || "").trim();
    if (s.length >= 2) {
      const angka = s.replace(/\D/g, "");
      data = data.filter(c => {
        const n = c.nama || "";
        if (n.startsWith(s) || n.endsWith(s)) return true;
        if (angka.length >= 3 && String(c.id).includes(angka)) return true;
        return false;
      });
    }
    res.json(data);
  });

  // Terapkan kategori ke banyak kontak sekaligus (massal via checkbox).
  app.post("/admin/api/kontak/kategori-massal", requireAdmin, async (req, res) => {
    try {
      const { keys = [], kode = "" } = req.body || {};
      if (!Array.isArray(keys) || !keys.length) return res.status(400).json({ error: "Tidak ada kontak dipilih" });
      let diubah = 0;
      for (const k of keys) if (db.setKodeKontak(k, kode)) diubah++;
      await notifyDashboard("Kategori Massal", "sukses", `${diubah} kontak → ${kode || "(kosong)"}`);
      await cadangSekarang();
      res.json({ success: true, diubah });
    } catch (e) {
      await notifyDashboard("Kategori Massal", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/admin/api/kontak", requireAdmin, async (req, res) => {
    try {
      const { channel, id, nama, kode, keterangan, izin } = req.body;
      if (!channel || !id) return res.status(400).json({ error: "channel dan id wajib diisi" });
      const k = db.kunci(channel, id);
      const existing = db.ambil(channel, id);
      const item = {
        channel, id: String(id), nama: nama || "",
        kode: kode || "", keterangan: keterangan || "",
        izin: izin !== false, berhenti: false,
        sumber: "manual", dibuat: existing?.dibuat || Date.now(),
        terakhirMasuk: 0, terakhirFollowup: 0,
        jumlahFollowup: 0, tanpaBalasan: 0, riwayatKirim: [], lead: {},
      };
      db.simpanKontak(item);
      await notifyDashboard("Tambah/Edit Kontak", "sukses", `${nama || id} (${kode || "tanpa kategori"})`);
      await cadangSekarang();
      res.json({ success: true, data: item, notif: "Kontak tersimpan, notifikasi terkirim" });
    } catch (e) {
      await notifyDashboard("Tambah/Edit Kontak", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.delete("/admin/api/kontak", requireAdmin, async (req, res) => {
    try {
      const { channel, id } = req.body;
      if (!channel || !id) return res.status(400).json({ error: "channel dan id wajib diisi" });
      db.ubah(channel, id, { berhenti: true, izin: false });
      await notifyDashboard("Nonaktifkan Kontak", "sukses", `${channel}:${id}`);
      await cadangSekarang();
      res.json({ success: true });
    } catch (e) {
      await notifyDashboard("Nonaktifkan Kontak", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/admin/api/tagihan", requireAdmin, (req, res) => {
    res.json(db.tagihanSemua());
  });

  app.post("/admin/api/tagihan", requireAdmin, async (req, res) => {
    try {
      const item = db.tagihanSimpan(req.body);
      await notifyDashboard("Buat Tagihan/Pengumuman", "sukses", item.judul || item.id);
      await cadangSekarang();
      res.json({ success: true, data: item });
    } catch (e) {
      await notifyDashboard("Buat Tagihan/Pengumuman", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.delete("/admin/api/tagihan", requireAdmin, async (req, res) => {
    try {
      db.tagihanHapus(req.body.id);
      await notifyDashboard("Hapus Tagihan/Pengumuman", "sukses", req.body.id);
      await cadangSekarang();
      res.json({ success: true });
    } catch (e) {
      await notifyDashboard("Hapus Tagihan/Pengumuman", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/admin/api/tagihan/kirim", requireAdmin, async (req, res) => {
    try {
      const { id, targetKode, customMessage } = req.body;
      const tagihan = db.tagihanAmbil(id);
      if (!tagihan) return res.status(404).json({ error: "Tagihan tidak ditemukan" });

      const { tambahAntrean, statusAntrean } = await import("./antrean.js");
      const targets = db.filterKontak({ kode: targetKode || "WALI_SANTRI", izin: true, berhenti: false });
      const items = targets.map((c) => {
        let pesan = customMessage || tagihan.isi;
        pesan = pesan.replace(/{nama}/g, c.nama || "Bapak/Ibu");
        pesan = pesan.replace(/{keterangan}/g, c.keterangan || tagihan.keteranganDefault || "");
        return { channel: c.channel, id: c.id, nama: c.nama, pesan };
      });
      const ditambah = tambahAntrean(items);
      await notifyDashboard("Kirim Tagihan", "sukses", `${ditambah} pesan "${tagihan.judul}" masuk antrian`);
      res.json({ success: true, queued: ditambah, antrean: statusAntrean() });
    } catch (e) {
      await notifyDashboard("Kirim Tagihan", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/admin/api/jadwal", requireAdmin, (req, res) => {
    res.json(db.jadwalSemua());
  });

  app.post("/admin/api/jadwal", requireAdmin, async (req, res) => {
    try {
      const item = db.jadwalSimpan(req.body);
      await notifyDashboard("Tambah/Edit Jadwal", "sukses", `${item.hari} ${item.jam} - ${item.namaGuru || item.mataPelajaran || item.id}`);
      await cadangSekarang();
      res.json({ success: true, data: item });
    } catch (e) {
      await notifyDashboard("Tambah/Edit Jadwal", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.delete("/admin/api/jadwal", requireAdmin, async (req, res) => {
    try {
      db.jadwalHapus(req.body.id);
      await notifyDashboard("Hapus Jadwal", "sukses", req.body.id);
      await cadangSekarang();
      res.json({ success: true });
    } catch (e) {
      await notifyDashboard("Hapus Jadwal", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/admin/api/kirim", requireAdmin, (req, res) => {
    res.json(db.kirimTerjadwalSemua());
  });

  app.post("/admin/api/kirim", requireAdmin, async (req, res) => {
    try {
      const item = db.kirimTerjadwalSimpan(req.body);
      await notifyDashboard("Buat Pengiriman Terjadwal", "sukses", `${item.judul} @ ${item.waktu || "-"}`);
      await cadangSekarang();
      res.json({ success: true, data: item });
    } catch (e) {
      await notifyDashboard("Buat Pengiriman Terjadwal", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.delete("/admin/api/kirim", requireAdmin, async (req, res) => {
    try {
      db.kirimTerjadwalHapus(req.body.id);
      await notifyDashboard("Hapus Pengiriman Terjadwal", "sukses", req.body.id);
      await cadangSekarang();
      res.json({ success: true });
    } catch (e) {
      await notifyDashboard("Hapus Pengiriman Terjadwal", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/admin/api/kirim/eksekusi", requireAdmin, async (req, res) => {
    try {
      const { id } = req.body;
      const item = db.kirimTerjadwalAmbil(id);
      if (!item) return res.status(404).json({ error: "Pengiriman tidak ditemukan" });

      const { tambahAntrean, statusAntrean } = await import("./antrean.js");
      const items = [];
      if (item.target === "grup" && item.grupIds?.length) {
        for (const gid of item.grupIds) items.push({ channel: "grup", id: gid, nama: gid, pesan: item.isi });
      } else if (item.target === "orang" && item.contactIds?.length) {
        for (const k of item.contactIds) {
          const [channel, ...rest] = k.split(":"); const cid = rest.join(":");
          const c = db.ambil(channel, cid);
          const pesan = item.isi.replace(/{nama}/g, c?.nama || "Bapak/Ibu");
          items.push({ channel, id: cid, nama: c?.nama || cid, pesan });
        }
      } else {
        const kodeTarget = item.targetKode || "WALI_SANTRI";
        for (const c of db.filterKontak({ kode: kodeTarget, izin: true, berhenti: false })) {
          const pesan = item.isi.replace(/{nama}/g, c.nama || "Bapak/Ibu");
          items.push({ channel: c.channel, id: c.id, nama: c.nama, pesan });
        }
      }
      const ditambah = tambahAntrean(items);
      if (!ditambah) return res.status(400).json({ error: "Tidak ada tujuan valid" });
      db.kirimTerjadwalSimpan({ ...item, terakhirKirim: new Date(Date.now() + 7 * 3600e3).toISOString() });
      await notifyDashboard("Eksekusi Pengiriman", "sukses", `${ditambah} pesan "${item.judul}" masuk antrian`);
      res.json({ success: true, queued: ditambah, antrean: statusAntrean() });
    } catch (e) {
      await notifyDashboard("Eksekusi Pengiriman", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/admin/api/grup/refresh", requireAdmin, async (req, res) => {
    try {
      await notifyProgress("Ambil Daftar Grup WA", "Memanggil sock.groupFetchAllParticipating()...");
      const { daftarGrupWA } = await import("./whatsapp-gratis.js");
      const groupList = await daftarGrupWA();
      
      res.json({ success: true, groups: groupList });
      await notifyDashboard("Ambil Daftar Grup WA", "sukses", `${groupList.length} grup ditemukan`);
    } catch (e) {
      await notifyDashboard("Ambil Daftar Grup WA", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/admin/api/impor/csv", requireAdmin, (req, res) => {
    try {
      res.json({ success: true, message: "Gunakan form impor di halaman" });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/admin/api/impor/teks", requireAdmin, async (req, res) => {
    try {
      const { csvTeks } = req.body;
      const count = db.imporCsvManual(csvTeks);
      await notifyDashboard("Impor Kontak CSV", "sukses", `${count} kontak diimpor`);
      await cadangSekarang();
      res.json({ success: true, imported: count });
    } catch (e) {
      await notifyDashboard("Impor Kontak CSV", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/admin/api/impor/jadwal-teks", requireAdmin, async (req, res) => {
    try {
      const { csvTeks } = req.body;
      const count = db.imporJadwalCsvManual(csvTeks);
      await notifyDashboard("Impor Jadwal CSV", "sukses", `${count} jadwal diimpor`);
      res.json({ success: true, imported: count });
    } catch (e) {
      await notifyDashboard("Impor Jadwal CSV", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/admin/api/impor/jadwal-file", requireAdmin, (req, res) => {
    try {
      res.json({ success: true, message: "Gunakan form impor jadwal di halaman" });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // ===== IMPOR KONTAK VIA AI (teks bebas / foto) =====
  app.post("/admin/api/impor/ai", requireAdmin, async (req, res) => {
    try {
      const { teks = "", gambarBase64 = "", mime = "image/jpeg" } = req.body || {};
      if (!teks.trim() && !gambarBase64) return res.status(400).json({ error: "Isi teks atau unggah foto dulu" });
      await notifyProgress("Impor Kontak via AI", gambarBase64 ? "Membaca foto & mengekstrak kontak..." : "Membaca teks & mengekstrak kontak...");
      const { ekstrakKontak } = await import("./ai.js");
      const hasil = await ekstrakKontak({ teks, gambarBase64, mime });
      const { baru, dilewati } = db.imporKontakArray(hasil);
      await notifyDashboard("Impor Kontak via AI", "sukses", `${baru} kontak baru, ${dilewati} dilewati (dari ${hasil.length} hasil AI)`);
      await cadangSekarang();
      res.json({ success: true, baru, dilewati, total: hasil.length, pratinjau: hasil.slice(0, 20) });
    } catch (e) {
      await notifyDashboard("Impor Kontak via AI", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  // ===== IMPOR KONTAK DARI GOOGLE CONTACTS (OAuth) =====
  app.get("/admin/api/google/status", requireAdmin, async (req, res) => {
    const g = await import("./google.js");
    res.json({ siap: g.siapGoogle(), terhubung: g.sudahTerhubung() });
  });

  app.get("/admin/api/google/auth", requireAdmin, async (req, res) => {
    const g = await import("./google.js");
    if (!g.siapGoogle()) return res.status(400).json({ error: "GOOGLE_CLIENT_ID/SECRET belum diisi" });
    const proto = req.get("x-forwarded-proto") || req.protocol;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || `${proto}://${req.get("host")}/admin/api/google/callback`;
    res.redirect(g.urlAuth(redirectUri));
  });

  app.get("/admin/api/google/callback", async (req, res) => {
    const g = await import("./google.js");
    const proto = req.get("x-forwarded-proto") || req.protocol;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || `${proto}://${req.get("host")}/admin/api/google/callback`;
    try {
      if (!g.cekState(req.query.state)) throw new Error("State tidak valid, coba hubungkan ulang");
      if (req.query.error || !req.query.code) throw new Error("Izin Google ditolak/dibatalkan");
      await g.tukarKode(req.query.code, redirectUri);
      await notifyDashboard("Hubungkan Google Contacts", "sukses", "Token tersimpan");
      res.redirect("/admin");
    } catch (e) {
      await notifyDashboard("Hubungkan Google Contacts", "gagal", e.message);
      res.status(400).send(`<h2>Gagal: ${e.message}</h2><a href="/admin">Kembali ke dashboard</a>`);
    }
  });

  app.post("/admin/api/google/import", requireAdmin, async (req, res) => {
    try {
      const g = await import("./google.js");
      if (!g.sudahTerhubung()) return res.status(400).json({ error: "Belum terhubung ke Google. Klik Hubungkan Google dulu." });
      await notifyProgress("Impor Google Contacts", "Mengambil kontak dari Google...");
      const kontak = await g.ambilKontak();
      const items = kontak.map((c) => ({ channel: "whatsapp", id: c.phone, nama: c.nama, kode: "", keterangan: "dari Google Contacts" }));
      const { baru, dilewati } = db.imporKontakArray(items);
      await notifyDashboard("Impor Google Contacts", "sukses", `${baru} baru, ${dilewati} dilewati (total ${items.length})`);
      await cadangSekarang();
      res.json({ success: true, baru, dilewati, total: items.length });
    } catch (e) {
      await notifyDashboard("Impor Google Contacts", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/admin/api/google/putus", requireAdmin, async (req, res) => {
    const g = await import("./google.js");
    g.putusGoogle();
    await notifyDashboard("Putuskan Google Contacts", "sukses", "Token dihapus");
    res.json({ success: true });
  });

  // ===== KLASIFIKASI KONTAK VIA AI (pengelompokan kategori) =====
  app.get("/admin/api/kontak/klasifikasi-status", requireAdmin, (req, res) => {
    res.json({ sisa: db.jumlahBelumDiklasifikasi() });
  });

  app.get("/admin/api/kontak/aturan", requireAdmin, (req, res) => {
    res.json({ aturan: db.ambilAturan() });
  });

  app.post("/admin/api/kontak/aturan", requireAdmin, (req, res) => {
    db.simpanAturan(req.body?.aturan || "");
    res.json({ success: true, aturan: db.ambilAturan() });
  });

  // Status antrian pengiriman
  app.get("/admin/api/antrean/status", requireAdmin, async (req, res) => {
    const { statusAntrean } = await import("./antrean.js");
    res.json(statusAntrean());
  });

  app.get("/admin/api/antrean/gagal", requireAdmin, async (req, res) => {
    const { daftarGagal } = await import("./antrean.js");
    res.json(daftarGagal());
  });

  app.get("/admin/api/tarik/list", requireAdmin, async (req, res) => {
    const { daftarTerkirim } = await import("./antrean.js");
    res.json(daftarTerkirim());
  });

  app.post("/admin/api/antrean/batal", requireAdmin, async (req, res) => {
    try {
      const { batalkanPending } = await import("./antrean.js");
      const dibatalkan = batalkanPending();
      await notifyDashboard("Batalkan Antrian", "sukses", `${dibatalkan} pesan dibatalkan`);
      try { await cadangSekarang(); } catch {}
      res.json({ success: true, dibatalkan });
    } catch (e) {
      await notifyDashboard("Batalkan Antrian", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/admin/api/tarik", requireAdmin, async (req, res) => {
    try {
      const { indices } = req.body || {};
      const { tambahTarik, statusAntrean } = await import("./antrean.js");
      const ditambah = tambahTarik(indices || []);
      if (!ditambah) return res.status(400).json({ error: "Tidak ada pesan yang bisa ditarik" });
      await notifyDashboard("Tarik Pesan", "sukses", `${ditambah} pesan akan ditarik bertahap + ucapan maaf`);
      res.json({ success: true, ditambah, antrean: statusAntrean() });
    } catch (e) {
      await notifyDashboard("Tarik Pesan", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/admin/api/kontak/pulihkan", requireAdmin, async (req, res) => {
    try {
      const { pulihkanTerhapus } = await import("./antrean.js");
      const dipulihkan = await pulihkanTerhapus();
      await notifyDashboard("Pulihkan Kontak", "sukses", `${dipulihkan} kontak dikembalikan`);
      if (dipulihkan) await cadangSekarang();
      res.json({ success: true, dipulihkan });
    } catch (e) {
      await notifyDashboard("Pulihkan Kontak", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/admin/api/kontak/klasifikasi-ai", requireAdmin, async (req, res) => {
    try {
      const limit = Math.min(Number(req.body?.limit) || 40, 80);
      const batch = db.kontakBelumDiklasifikasi(limit);
      if (!batch.length) return res.json({ success: true, diproses: 0, sisa: 0, pesan: "Semua kontak sudah berkategori" });
      await notifyProgress("Klasifikasi Kontak AI", `Mengelompokkan ${batch.length} kontak...`);
      const { klasifikasiKontak } = await import("./ai.js");
      const hasil = await klasifikasiKontak(batch, db.ambilAturan());
      let diubah = 0;
      for (const h of hasil) if (db.setKodeKontak(h.kunci, h.kode)) diubah++;
      const sisa = db.jumlahBelumDiklasifikasi();
      res.json({ success: true, diproses: diubah, sisa });
      if (sisa === 0) {
        await notifyDashboard("Klasifikasi Kontak AI", "sukses", "Semua kontak selesai dikelompokkan");
        await cadangSekarang();
      }
    } catch (e) {
      await notifyDashboard("Klasifikasi Kontak AI", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  // ===== PERINGATAN BAHAYA / KEGAWATDARURATAN =====
  app.post("/admin/api/bahaya/kirim", requireAdmin, async (req, res) => {
    try {
      const { teks, target, kategori, grupIds, contactIds } = req.body;
      if (!teks || !teks.trim()) return res.status(400).json({ error: "Pesan kosong" });
      if (teks.length > 1500) return res.status(400).json({ error: "Pesan maksimal 1500 karakter" });

      const { tambahAntrean, statusAntrean } = await import("./antrean.js");
      const items = [];
      if (target === "grup" && grupIds?.length) {
        for (const gid of grupIds) items.push({ channel: "grup", id: gid, nama: gid, pesan: teks });
      } else if (target === "semua") {
        for (const c of db.semua().filter(c => c.izin !== false && !c.berhenti)) items.push({ channel: c.channel, id: c.id, nama: c.nama, pesan: teks });
      } else if (target === "kategori") {
        if (contactIds?.length) {
          for (const k of contactIds) {
            const [channel, ...rest] = k.split(":"); const id = rest.join(":");
            items.push({ channel, id, nama: db.ambil(channel, id)?.nama || id, pesan: teks });
          }
        } else {
          for (const c of db.filterKontak({ kode: kategori, izin: true, berhenti: false })) items.push({ channel: c.channel, id: c.id, nama: c.nama, pesan: teks });
        }
      } else if (target === "orang") {
        for (const k of (contactIds || [])) {
          const [channel, ...rest] = k.split(":"); const id = rest.join(":");
          items.push({ channel, id, nama: db.ambil(channel, id)?.nama || id, pesan: teks });
        }
      }
      const ditambah = tambahAntrean(items);
      if (!ditambah) return res.status(400).json({ error: "Tidak ada tujuan valid" });
      await notifyDashboard("Peringatan Bahaya", "sukses", `${ditambah} pesan masuk antrian → ${target}`);
      res.json({ success: true, queued: ditambah, antrean: statusAntrean() });
    } catch (e) {
      await notifyDashboard("Peringatan Bahaya", "gagal", e.message);
      res.status(500).json({ error: e.message });
    }
  });

  // ======================= END ADMIN DASHBOARD =======================

  // Ekspor cadangan: kontak, jadwal follow-up, dan sesi WhatsApp.
  app.get("/sync/export", (req, res) => {
    if (!rahasia() || req.get("x-sync-secret") !== rahasia()) {
      return res.status(401).json({ error: "tidak berwenang" });
    }
    const daftar = [...BERKAS_CADANGAN, ...daftarBerkasSesi()];
    const berkas = {};
    for (const relatif of daftar) {
      const isi = bacaBerkas(relatif);
      if (isi !== null) berkas[relatif] = isi;
    }
    res.json({ waktu: new Date().toISOString(), mode, jumlahBerkas: Object.keys(berkas).length, berkas });
  });

  // Impor cadangan dari server lain (dipakai saat mau menyerahkan tugas / memulihkan).
  app.post("/sync/import", (req, res) => {
    if (!rahasia() || req.get("x-sync-secret") !== rahasia()) {
      return res.status(401).json({ error: "tidak berwenang" });
    }
    const berkas = req.body?.berkas;
    if (!berkas || typeof berkas !== "object") return res.status(400).json({ error: "isi berkas kosong" });

    const ditulis = [];
    const dilewati = [];
    for (const [relatif, isiBase64] of Object.entries(berkas)) {
      if (typeof isiBase64 !== "string") continue;
      if (!relatif.startsWith("data/") && !relatif.startsWith("sesi-wa/")) continue;
      if (relatif.includes("..")) continue;
      if (relatif.startsWith("sesi-wa/") && siapKirim()) {
        dilewati.push(relatif);
        continue;
      }
      const tujuan = keJalur(relatif);
      if (!tujuan) continue;
      try {
        fs.mkdirSync(dirname(tujuan), { recursive: true });
        const sementara = `${tujuan}.tmp-${Date.now()}`;
        fs.writeFileSync(sementara, Buffer.from(isiBase64, "base64"));
        fs.renameSync(sementara, tujuan);
        ditulis.push(relatif);
      } catch (e) {
        console.error(`[sync] gagal menulis ${relatif}: ${e.message}`);
      }
    }
    res.json({ status: "ok", ditulis, jumlah: ditulis.length, dilewati: dilewati.length });
  });

  const port = Number(process.env.PORT || 7860);
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`Server web (halaman QR + Admin Dashboard) berjalan di port ${port}`);
  });
  return server;
}