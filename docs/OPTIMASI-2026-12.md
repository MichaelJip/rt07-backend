# Optimasi & Pembersihan Backend — Branch `chore/optimize-backend`

Dibuat: Senin, 21 Desember 2026.

Dokumen ini menjelaskan **setiap perubahan**: apa yang berubah, kenapa, dan efeknya ke
frontend/server. Urutannya dari yang paling penting dirasakan.

---

## 1. Bug yang ikut diperbaiki

| # | Masalah | Perbaikan |
|---|---|---|
| 1 | **`POST /user/import` kemungkinan besar selalu error.** Kode memakai `req.file.buffer`, padahal multer di [media.middleware.ts](../src/middleware/media.middleware.ts) memakai `diskStorage` (file ada di `req.file.path`, `buffer` kosong). `importIuran` sudah benar, `importUsers` belum. | `importUsers` sekarang baca file dari disk, lalu file temp dihapus (sebelumnya juga bikin `uploads/` menumpuk). |
| 2 | **Urutan iuran & pengeluaran tidak berlaku.** `.sort({ created_at: -1 })` memakai field yang tidak ada; field aslinya `createdAt` (dari `timestamps: true`). | Diganti `createdAt`. **Efek: urutan list berubah menjadi terbaru dulu** (yang seharusnya sejak awal). |
| 3 | **Hook password rawan merusak login.** `pre("save")` di user meng-hash ulang password setiap `.save()`. Sekarang aman karena user tidak pernah di-`save()`, tapi satu baris kode baru yang memakainya akan merusak password. | Ditambah `if (!this.isModified("password")) return;`. |
| 4 | Export user dengan `?ids=` yang bukan ObjectId valid → error 500 (CastError). | Id tidak valid diabaikan. |

## 2. Performa (query database)

Pola lama: **loop `await findOne()` lalu `await create()` per user/per bulan** (N+1 query).
Pola baru: **ambil data yang sudah ada dengan 1 query → hitung di memori → `insertMany` sekali.**

| Tempat | Sebelum | Sesudah |
|---|---|---|
| Cron tgl 1 ([generateIuran.ts](../src/config/generateIuran.ts)) | 2 query × jumlah warga | 2 query total |
| `POST /auth/register` | 1 `create` per bulan (backfill `created_at`) | 1 `insertMany` |
| `POST /iuran/record-payment` | `findOne` + update/create per periode | 1 `find`, 1 `updateMany`, 1 `insertMany` |
| `POST /iuran/create-yearly` | warga × 12 `findOne` + create | 1 `find`, 1 `insertMany` |
| `GET /user` | memuat **semua** user ke memori lalu `slice()` | `skip/limit` + `countDocuments` di database |
| `getCurrentBalance()` | 5 query berurutan, event completed dimuat ke memori | 5 aggregate paralel (`Promise.all`), dijumlah di MongoDB |
| Status user → active / restore | `findOne` | `exists()` (tidak membawa dokumen) |

**Index baru** (dibuat otomatis oleh Mongoose saat server start):
- Iuran `{ status, period }` — dipakai ringkasan status, saldo, export, cron jatuh tempo.
- User `{ isDeleted, status, username }` — dipakai list `GET /user`.

> Catatan: untuk RT kecil perbedaannya baru terasa saat data besar atau import banyak baris,
> tapi pola barunya juga lebih aman (lebih sedikit round-trip ke database).

## 3. Import & Export — apa yang dioptimalkan

**`POST /iuran/import`** ([iuran.controller.ts](../src/controller/iuran.controller.ts))
- Sebelumnya: per baris Excel, tiap bulan `iuranModel.create()` satu-satu. 100 warga × 60 bulan
  ≈ **6.000 query**. Sekarang 1 `deleteMany` + 1 `insertMany` per warga ≈ **200 query**.
- Hanya memuat `username` & `address` untuk pencocokan user (bukan seluruh dokumen).
- Puluhan `console.log` per baris dihapus (jadi 1 baris ringkasan).
- `generatePeriods` dipindah ke [period.ts](../src/utils/period.ts) (dipakai bersama).
- Perilaku tidak berubah: tetap "clean slate" per user, `is_imported: true`, user baru dibuat
  dengan `create()` (harus `create`, bukan `insertMany`, karena hook hash password hanya jalan di `create/save`).

**`POST /user/import`** ([auth.controller.ts](../src/controller/auth.controller.ts))
- Sebelumnya: 2 query cek duplikat **per baris**. Sekarang 1 query untuk semua email+username di file.
- Duplikat **antar baris di file yang sama** sekarang ikut terdeteksi (dulu baris kedua baru error di database).
- Iuran bulan berjalan dikumpulkan lalu `insertMany` sekali di akhir.

**`GET /iuran/export`**
- 2 query berjalan paralel dan hanya mengambil field yang dipakai (`username, address` /
  `user, period, amount`), bukan seluruh dokumen.
- Pembentukan Excel (ExcelJS) sudah efisien; tidak diubah.

**Yang belum dioptimalkan (sengaja):** ExcelJS memuat seluruh workbook di memori. Untuk ratusan
baris tidak masalah. Kalau suatu hari ribuan baris, pindah ke `ExcelJS.stream.xlsx.WorkbookWriter`.

## 4. Keamanan

1. **Response error tidak lagi membocorkan detail internal** ([response.ts](../src/utils/response.ts),
   [error.middleware.ts](../src/middleware/error.middleware.ts)). Sebelumnya error Mongoose/driver
   dikirim mentah ke klien (nama koleksi, struktur query, kadang stack).
   - Pesan validasi tulisan kita sendiri (string) → tetap dikirim seperti biasa. **Frontend tidak terpengaruh.**
   - Error tak terduga → detail hanya di **log server** (`pm2 logs`); klien terima `data: null`.
   - Saat `NODE_ENV !== "production"` (dev lokal) detail tetap tampil supaya debug mudah.
     `ecosystem.config.js` sudah set `NODE_ENV=production`.
   - Error upload multer (file > 2 MB) → 400 dengan pesan jelas (dulu 500 "server error").
   - Duplicate key (username/email) → 409 "Data sudah terdaftar (duplikat)" (dulu 500).
   - JSON body rusak → 400 (dulu 500).
2. **`GET /user` tidak lagi memverifikasi JWT manual** di dalam controller. Ada middleware baru
   [optionalAuth.middleware.ts](../src/middleware/optionalAuth.middleware.ts): tanpa token = tetap
   publik; token valid = `req.user` terisi; token rusak/expired = 403. **Endpoint-nya sama,
   tidak ada API baru, perilaku ke frontend sama.**
3. **Pencarian `?search=` di-escape** ([regex.ts](../src/utils/regex.ts)) supaya input seperti
   `(a+)+$` tidak bisa membebani CPU (ReDoS).
4. `PORT` dibaca dari env (`process.env.PORT`), default tetap 3000 — **tidak perlu ubah nginx/PM2**.

### 4b. Hardening tahap 2 (setelah audit keamanan)

| Perubahan | Detail |
|---|---|
| 🔴 **`POST /auth/register` kini wajib login admin** | Sebelumnya publik dan `role` diambil dari body → siapa pun bisa membuat akun admin. FE hanya memanggilnya dari `CreateUserDialog` (panel admin, token sudah terkirim), jadi tidak ada yang putus. |
| **Rate limit** ([rateLimit.middleware.ts](../src/middleware/rateLimit.middleware.ts)) | Login: 10 percobaan **gagal** / 15 menit / IP → 429 (login sukses tidak dihitung). Seluruh `/api`: 300 request / menit / IP. |
| **`trust proxy`** | Wajib karena di belakang nginx; tanpa ini semua orang terlihat berasal dari satu IP dan 1 orang yang salah password memblokir semua. nginx sudah mengirim `X-Forwarded-For`. |
| **Whitelist upload** ([media.middleware.ts](../src/middleware/media.middleware.ts)) | Field `file` (import) hanya `.xlsx`; field lain hanya jpg/jpeg/png/webp. Menutup upload `.html`/`.svg` yang bisa jadi stored XSS lewat `/uploads`. |
| **Login menolak non-string** | `identifier`/`password` berupa objek (`{"$ne":null}`) ditolak → menutup NoSQL injection. |
| **Token dicek ke DB** ([authUser.ts](../src/utils/authUser.ts)) | User yang dihapus / berstatus `moved` langsung ditolak walau token belum expired; role diambil dari DB sehingga perubahan role langsung berlaku. Biaya: 1 query ringan (`findById` by `_id`) per request ber-auth. |
| **Query string dipaksa string** | `status`, `period`, `search`, `userId` di iuran/event/pengeluaran/inventory; `search` di-escape regex. |
| **`CORS_ORIGINS` (opsional)** | Isi di `.env` untuk membatasi origin, mis. `https://rt07.example.com,https://admin.example.com`. Kosong = semua origin (perilaku lama). |

**Tidak diubah (sesuai keputusan):** password default `password123` dan algoritma hash — login web
hanya untuk admin. JWT sudah berisi `id` + `role` saja (bukan seluruh data user), jadi tidak ada yang perlu dikecilkan.

## 5. Kebersihan kode

- `IURAN_AMOUNT = 50000` di [constants.ts](../src/utils/constants.ts) menggantikan angka `"50000"`
  yang tersebar di 8 tempat. Ganti nominal cukup di satu baris.
- [period.ts](../src/utils/period.ts): `toPeriod`, `getCurrentPeriod`, `generatePeriods`
  menggantikan rumus `${year}-${String(month).padStart(2,"0")}` yang diulang belasan kali.
- `body-parser` diganti `express.json()` bawaan Express 5.
- Route `DELETE /inventory/:id` ditulis ulang dengan gaya yang sama seperti route lain
  (sebelumnya handler terselip di dalam array middleware; hasilnya sama).
- `console.log` debug di import iuran dikurangi. (Total 114 `console.log` di project; sisanya
  dibiarkan karena berguna di `pm2 logs`.)

## 6. Dihapus

| Yang dihapus | Alasan |
|---|---|
| `IuranSubmitWargaDTO`, `UpdatePasswordDTO` ([zodSchema.ts](../src/utils/zodSchema.ts)) | Dicek dengan grep: tidak diimport di mana pun. `updateUser` tidak mengubah password (hanya username/email/alamat/telepon/role/foto). |
| `sendToUsers` di notification service | Tidak pernah dipanggil (cron memakai `sendToRole` dan `sendToUser`). |
| `mediaMiddleware.array()` | Tidak dipakai. `single()` (7 route) dan `any()` (3 route) **tetap ada**. |
| `src/scripts/dropUniqueIndex.ts`, `addSlugsToEvents.ts`, `addSlugsToPengeluaran.ts`, `linkPengeluaranToEvents.ts` + 3 script `migrate:*` di package.json | Migrasi sekali jalan yang sudah selesai. Masih ada di git history. |
| `POST /auth/push-token` + `PushTokenDTO` | Sisa aplikasi Expo lama; FE sekarang website, tidak ada yang memanggil. Field `expoPushToken` di model & `notification.service` **belum** dihapus (lihat bagian 8). |
| `vercel.json` | App jalan di VPS (PM2 + nginx), bukan Vercel. |
| `rt07-20261201.tar.gz.enc` **dari git** (file lokal tetap ada) + `*.enc`, `*.tar.gz` di `.gitignore` | Backup tidak boleh ada di repo. ⚠️ File masih ada di **history commit "migrasi"**; kalau repo dibuka ke orang lain, history perlu dibersihkan (`git filter-repo`). |
| `@types/dotenv`, `@types/mongoose`, `@types/body-parser`, `body-parser` | `@types/dotenv` & `@types/mongoose` adalah paket stub usang: `dotenv` dan `mongoose` **sendiri tetap dipakai** dan sudah membawa tipe TypeScript bawaan. |
| `@types/*`, `typescript`, `ts-node`, `nodemon` → dipindah ke `devDependencies` | Bukan kode runtime. `deploy.sh` memakai `npm install --production=false` jadi build di VPS tetap jalan. |

**Sengaja dipertahankan** (belum ada konfirmasi pemakaian): `/iuran/create-yearly`,
`/iuran/cleanup-future` (Anda yang pakai), `webhook-server.js`, `ecosystem-webhook.config.js`,
`deploy.sh`. `VPS-DEPLOYMENT-GUIDE.txt` dan `docs/DEPLOYMENT.md` juga dipertahankan: isinya
berbeda (txt = walkthrough 17 langkah dari VPS kosong; md = deploy + operasional).

## 7. Cara deploy ke VPS (urutan: BACKEND dulu, baru FE)

`deploy.sh` melakukan `git pull origin main`, jadi **branch ini harus sudah di-merge ke `main`
dan di-push** sebelum menjalankannya di VPS. Backend baru kompatibel dengan FE lama (register tetap
menerima JSON, bentuk response sama), jadi FE boleh menyusul kapan saja setelah backend naik.

1. Di lokal: merge `chore/optimize-backend` ke `main`, lalu `git push origin main`.
2. Di VPS, **sebelum** deploy, tambahkan di `.env` (opsional tapi disarankan):
   ```
   CORS_ORIGINS=https://domain-website-anda.com
   ```
   (pisah koma bila lebih dari satu; kosong = semua origin diizinkan seperti sebelumnya).
3. Di VPS: `cd /var/www/rt-backend && ./deploy.sh`
   (pull → `npm install --production=false` → `npm run build` → `pm2 restart` → `pm2 save`).
   `npm install` akan menambah `express-rate-limit`, dan menghapus `body-parser` + paket `@types` usang.
4. Cek: `pm2 logs rt-backend --lines 50` — harus ada "Server is up at PORT 3000" tanpa error.
   Index baru dibuat otomatis saat start (instan di data kecil).
5. Uji cepat:
   - `curl -i https://API/api/` → 200.
   - Login admin dari FE → berhasil.
   - `POST /api/auth/register` **tanpa token** → harus **403** (sebelumnya terbuka).
   - 11× login salah → percobaan ke-11 mendapat **429**.
6. Setelah backend sehat, deploy FE (lihat `RT07-Unggul-Website/docs/PERUBAHAN-2026-12.md`).

**Rollback** bila ada masalah: di VPS `git log --oneline` lalu
`git checkout <commit-sebelum-merge> && npm install --production=false && npm run build && pm2 restart rt-backend`
(atau `git revert` merge-nya di lokal lalu deploy ulang). Index baru yang sudah terbentuk aman
dibiarkan; tidak ada perubahan struktur data, jadi tidak perlu migrasi balik.

**Yang berubah perilakunya bagi pengguna:** urutan list iuran/pengeluaran sekarang terbaru dulu;
`POST /auth/register` butuh login admin; upload hanya jpg/png/webp (gambar) dan .xlsx (import);
error server tidak lagi menampilkan detail internal.

## 8. Belum dikerjakan (saran lanjutan)

- Memecah `auth.controller.ts` (±900 baris) dan `iuran.controller.ts` (±1.000 baris) jadi
  service per fitur — perubahan besar, lebih aman dibuat PR terpisah.
- `UserLoginDTO.safeParse()` di login hasilnya tidak diperiksa (validasi tidak berfungsi). Belum
  diubah karena mengaktifkannya bisa menolak login yang selama ini lolos.
- Hash password pbkdf2 1000 iterasi dengan salt global — lemah, tapi diputuskan tidak diubah.
- Folder `receipts/` terus bertambah (PDF struk tidak pernah dihapus).

## 9. Tambahan: hapus sisa aplikasi Expo

Dikerjakan setelah konfirmasi (aplikasi mobile lama sudah tidak dipakai):

- Dihapus `src/services/notification.service.ts`, dependency `expo-server-sdk`, field `expoPushToken` di model User.
- Cron `generateIuran.ts`: bagian kirim push di tgl 1 dihapus (pembuatan iuran tetap jalan), dan **cron pengingat jatuh tempo tgl 10 dihapus seluruhnya** (isinya hanya mengirim push). Efek: tidak ada lagi pengingat otomatis.
- Dihapus endpoint `PATCH /auth/profile` + `UpdateProfileDTO` (tidak dipakai FE web; admin mengubah user lewat `PATCH /user/:id`).
- Data lama: field `expoPushToken` yang mungkin masih ada di dokumen MongoDB tidak berbahaya (diabaikan Mongoose). Boleh dibersihkan dengan `db.users.updateMany({}, {$unset:{expoPushToken:""}})`.
- Username: FE sekarang min 5 karakter (sama dengan BE), supaya error muncul di form, bukan dari server.

