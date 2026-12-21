# Checklist Sebelum Deploy — Backend (rt07-backend)

Pasangan: `RT07-Unggul-Website/docs/PRE-DEPLOY-CHECKLIST.md`. **Deploy backend dulu, FE sesudahnya.**
Cara deploy & rollback: [OPTIMASI-2026-12.md](OPTIMASI-2026-12.md) bagian 7.

---

## 1. Environment variable (`.env` di VPS, bukan di git)

| Variable | Wajib | Keterangan |
|---|---|---|
| `DATABASE_URL` | ✅ | String koneksi MongoDB. Kosong → server **langsung berhenti** dengan pesan jelas. |
| `SECRET` | ✅ | Kunci JWT **dan salt hash password**. Kosong → server berhenti. |
| `CORS_ORIGINS` | ➖ | Daftar origin FE, pisah koma. Kosong = semua origin diizinkan. |
| `PORT` | ➖ | Default `3000` (nginx menunjuk ke sini — jangan diubah tanpa ubah nginx). |
| `NODE_ENV` | — | Sudah di-set `production` oleh `ecosystem.config.js`. Menentukan error detail disembunyikan. |

> 🚨 **JANGAN mengganti `SECRET` di server yang sudah berjalan.** Password di-hash dengan
> `SECRET` sebagai salt ([encryption.ts](../src/utils/encryption.ts)), jadi mengganti nilainya
> membuat **semua password tidak valid** (tidak ada yang bisa login, termasuk admin) dan semua
> token ikut batal. Salin nilai lama persis saat pindah server.

### Cara mengisi `CORS_ORIGINS` dengan benar
- Isi **origin** FE persis seperti di address bar browser: skema + host (+ port), **tanpa path,
  tanpa `/` di akhir**. Contoh: `https://rt07.example.com`
- `https://example.com` dan `https://www.example.com` adalah **dua origin berbeda** — tulis keduanya
  bila dua-duanya dipakai: `https://example.com,https://www.example.com`
- Kalau panel admin di subdomain lain, tambahkan juga.
- Aplikasi mobile / curl / Postman tidak terpengaruh CORS.
- Jika FE memanggil lewat rewrite Next (`NEXT_PUBLIC_API_BASE_URL` kosong), CORS tidak berlaku
  untuk jalur itu; lihat checklist FE §2 soal rate limit.
- Setelah `pm2 restart`, log harus menampilkan `CORS dibatasi ke: ...`. Kalau tertulis
  "semua origin diizinkan", variabelnya tidak terbaca (cek lokasi `.env` = folder tempat PM2 dijalankan).

---

## 2. Sebelum deploy
- [ ] `npx tsc --noEmit` dan `npm run build` sukses di lokal.
- [ ] `git status` bersih; branch sudah di-merge ke `main` dan di-`push` (karena `deploy.sh` = `git pull origin main`).
- [ ] Tidak ada secret / file backup di diff (`git diff main --stat`; `.env`, `*.enc`, `*.tar.gz` ter-ignore).
- [ ] Jika menambah env baru: sudah ada di [.env.example](../.env.example) (nama saja, tanpa nilai).

## 3. Persiapan di VPS
- [ ] **Backup database**: `mongodump` (atau skrip backup Drive) — pastikan file-nya benar-benar ada.
- [ ] **Backup `uploads/` dan `receipts/`** (backup DB TIDAK berisi foto): `tar czf uploads-$(date +%F).tgz uploads receipts`.
- [ ] Catat commit yang sedang jalan untuk rollback: `git rev-parse --short HEAD`.
- [ ] `pm2 status` → `rt-backend` online; `df -h` → disk cukup.
- [ ] `.env` berisi `DATABASE_URL`, `SECRET` (nilai lama!), dan `CORS_ORIGINS` (opsional).

## 4. Deploy
```bash
cd /var/www/rt-backend && ./deploy.sh
```
- [ ] Skrip selesai tanpa error (`✅ Deployment completed`).
- [ ] `pm2 logs rt-backend --lines 50`: ada `Server is up at PORT 3000` dan baris CORS; tidak ada error merah.
      Jika muncul `[env] Variabel wajib belum diisi…` → perbaiki `.env`, lalu `pm2 restart rt-backend --update-env`.

## 5. Uji cepat sesudah deploy (curl / browser)
```bash
curl -i https://API-ANDA/                                  # 200 "server is up"
curl -i -X POST https://API-ANDA/api/auth/register \
  -H 'Content-Type: application/json' -d '{}'              # HARUS 403 (bukan 400/200)
curl -i -H 'Origin: https://situs-lain.com' https://API-ANDA/api/inventory
                                                           # tanpa header Access-Control-Allow-Origin (jika CORS dibatasi)
curl -i -H 'Origin: https://DOMAIN-FE-ANDA' https://API-ANDA/api/inventory
                                                           # ada Access-Control-Allow-Origin: https://DOMAIN-FE-ANDA
```
- [ ] 11× login salah dari satu IP → percobaan ke-11 = **429**; login normal dari IP lain tetap bisa.
- [ ] Login admin dari FE berhasil.
- [ ] Halaman publik (daftar warga, pengeluaran, inventaris, laporan keuangan) memuat data.
- [ ] Daftar iuran & pengeluaran: urutan sekarang **terbaru dulu** (perubahan disengaja).
- [ ] Saldo di laporan keuangan **sama** dengan sebelum deploy (angka dihitung dengan cara baru — bandingkan!).
- [ ] Buat user baru dengan foto, import Excel user & iuran, catat bayar + revert, export iuran.

## 6. Pantau setelah deploy
- [ ] `pm2 logs rt-backend` ±15 menit: tidak ada error berulang.
- [ ] Jika ada error 500 yang membingungkan di FE: detailnya **hanya ada di log server**
      (klien sengaja tidak menerima detail).
- [ ] Hari ke-1 bulan berikutnya (00:01): cek iuran bulanan terbentuk — cron kini memakai
      `insertMany`. Bisa dites lebih awal dengan membandingkan jumlah user aktif vs iuran bulan berjalan.

## 7. Rollback (jika perlu)
```bash
git checkout <commit-sebelumnya> && npm install --production=false && npm run build && pm2 restart rt-backend
```
Tidak ada migrasi data; index baru aman dibiarkan.

---

## Lampiran: bagaimana tim profesional mengelola env & deploy
- **Konfigurasi dipisah dari kode** (prinsip *12-factor*): kode di git, nilai (secret, URL, origin)
  di server/penyimpanan rahasia. Git hanya memuat **nama** variabel (`.env.example`).
- **Satu sumber kebenaran per environment** (dev / staging / production), nilainya berbeda.
  Tim kecil: `.env` di server dengan izin file `chmod 600`. Tim lebih besar: secret manager
  (Doppler, AWS SSM / Secrets Manager, GCP Secret Manager, Vault) atau variabel di CI/CD yang
  disuntikkan saat deploy; tidak ada orang yang mengetik secret manual di server.
- **Perubahan env bersifat *additive & aman default***: variabel baru dibuat agar kalau kosong
  perilaku lama tetap jalan (seperti `CORS_ORIGINS`). Urutan aman: **(1)** tambah env di server
  (kode lama mengabaikannya), **(2)** deploy kode, **(3)** verifikasi, **(4)** baru perketat.
  Variabel yang kalau salah membuat sistem tidak aman/rusak dibuat **wajib + fail fast** (seperti `SECRET`).
- **Deploy dengan checklist + smoke test + rencana rollback**, dan **backup sebelum perubahan**.
  Perusahaan besar mengotomatiskannya (CI menjalankan tes & build, deploy bertahap / canary,
  rollback satu perintah); untuk skala RT, dokumen ini sudah setara versi manualnya.
