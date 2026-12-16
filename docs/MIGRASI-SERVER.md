# Migrasi Server — RT07 Backend

Panduan pindah VPS: dari server lama (down) ke VPS baru, **fokus biar server cepat UP
dulu supaya warga bisa pakai**, lalu restore data dari backup Google Drive, lalu pasang
**auto-backup mingguan + bulanan**.

Pelengkap dari [DEPLOYMENT.md](DEPLOYMENT.md) (deploy dasar) dan
[backup-drive-guide.md](backup-drive-guide.md) (detail backup/restore). Dokumen ini
menggabungkan keduanya jadi satu alur migrasi yang berurutan.

Dibuat: Selasa, 16 Desember 2026.

---

## ⚠️ Baca dulu sebelum mulai

1. **Backup Drive hanya berisi DATABASE, BUKAN file gambar.** Skrip backup lama cuma
   `mongodump`. Folder `uploads/` dan `receipts/` (foto struk, inventaris, event)
   **tidak ada di backup Drive**. Kalau server lama masih bisa diakses walau sebentar,
   **salin dua folder itu dari server lama** (lihat Langkah 5). Kalau server lama sudah
   hilang total, data teks tetap aman, tapi link gambar lama akan rusak (404) — aplikasi
   tetap jalan normal, hanya gambar lama yang hilang. Skrip backup baru di Langkah 8 sudah
   diperbaiki supaya `uploads/`+`receipts/` ikut di-backup ke depannya.

2. **Password enkripsi backup WAJIB sudah ada di tangan.** Semua file `.enc` di Drive
   tidak bisa dibuka tanpa password yang dulu dipakai (ada di password manager Anda, lihat
   [backup-drive-guide.md](backup-drive-guide.md)). Tanpa ini, restore mustahil.

3. **Masalah kemarin = down 3 hari (keandalan provider), bukan kurang spek.** Spek 1 GB
   RAM setara server lama dan cukup untuk skala RT. Pastikan provider baru punya reputasi
   uptime bagus — itu yang menentukan, bukan angka RAM.

---

## 📋 Yang harus disiapkan (checklist awal)

- [ ] Akses SSH ke VPS baru (IP, user, password/key)
- [ ] File backup `.enc` terbaru dari Google Drive (atau akses rclone untuk ambil)
- [ ] **Password enkripsi** backup (dari password manager)
- [ ] Isi `.env` lama: nilai `SECRET` (JWT) dan `DATABASE_URL` — `SECRET` **wajib sama**
      dengan server lama, kalau beda semua token login warga jadi tidak valid
- [ ] URL repository Git backend
- [ ] Akses pengaturan DNS domain (untuk pointing ke IP baru)
- [ ] (Kalau bisa) akses ke server lama untuk menyalin folder `uploads/` & `receipts/`

> **Catatan path:** dokumen ini pakai user `Michael` dan app di `/var/www/rt-backend`
> (mengikuti dokumen lama). Ganti sesuai VPS baru Anda — cek dengan `whoami`. Nama
> database: **`db-rt-07-unggul`**.

---

## Langkah 1 — Setup dasar server baru

```bash
# Update sistem
sudo apt update && sudo apt upgrade -y

# Buat swap 2 GB (WAJIB di box 1 GB RAM — cegah OOM saat build/backup)
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h   # pastikan swap muncul
```

---

## Langkah 2 — Install stack (Node, MongoDB, PM2, nginx, git, rclone)

```bash
# Node.js 18
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt install -y nodejs

# MongoDB 6.0
wget -qO - https://www.mongodb.org/static/pgp/server-6.0.asc | sudo apt-key add -
echo "deb [ arch=amd64,arm64 ] https://repo.mongodb.org/apt/ubuntu focal/mongodb-org/6.0 multiverse" | sudo tee /etc/apt/sources.list.d/mongodb-org-6.0.list
sudo apt update && sudo apt install -y mongodb-org
sudo systemctl enable --now mongod

# PM2, git, nginx, tools backup
sudo npm install -g pm2
sudo apt install -y git nginx
curl https://rclone.org/install.sh | sudo bash
```

**Batasi cache MongoDB** supaya tidak rakus RAM di box 1 GB. Edit `/etc/mongod.conf`,
tambahkan di bawah `storage:`:

```yaml
storage:
  wiredTiger:
    engineConfig:
      cacheSizeGB: 0.4
```

Lalu `sudo systemctl restart mongod`.

---

## Langkah 3 — Deploy aplikasi

```bash
sudo mkdir -p /var/www && cd /var/www
sudo git clone <URL-REPO> rt-backend
sudo chown -R $USER:$USER /var/www/rt-backend
cd /var/www/rt-backend

# Buat .env (SECRET WAJIB sama dengan server lama!)
nano .env
```

Isi `.env`:

```env
DATABASE_URL=mongodb://localhost:27017/db-rt-07-unggul
SECRET=<SECRET-SAMA-DENGAN-SERVER-LAMA>
```

Install, build, siapkan logs:

```bash
npm install
npm run build        # kalau build di server kehabisan RAM, lihat catatan di bawah
mkdir -p logs uploads receipts
```

> **Kalau `npm run build` gagal / server hang (OOM):** swap di Langkah 1 harusnya cukup.
> Alternatif paling aman: build di laptop lokal (`npm run build`), lalu kirim folder
> `dist/` ke server: `rsync -avz dist/ user@IP_BARU:/var/www/rt-backend/dist/`.

**Turunkan `max_memory_restart`** di [../ecosystem.config.js](../ecosystem.config.js)
dari `"1G"` jadi `"450M"` (di box 1 GB, set 1G artinya PM2 tak pernah restart duluan —
OS yang OOM-kill, lebih berbahaya).

Jalankan:

```bash
pm2 start ecosystem.config.js --env production
pm2 save
pm2 startup        # ikuti perintah yang muncul, biar auto-start saat reboot
pm2 logs rt-backend --lines 30   # pastikan "Server is up at PORT 3000"
```

---

## Langkah 4 — Restore database dari Google Drive

Setup rclone dulu (remote `gdrive`) — ikuti **Bagian 3** di
[backup-drive-guide.md](backup-drive-guide.md) (butuh browser di laptop untuk authorize).

Lalu ambil & restore backup terbaru:

```bash
mkdir -p /home/Michael/restore && cd /home/Michael/restore

# Lihat daftar backup, ambil yang terbaru
rclone ls gdrive:RT07-Backups/
rclone copy gdrive:RT07-Backups/rt07-TANGGAL.tar.gz.enc /home/Michael/restore/

# Siapkan file password enkripsi (dari password manager)
echo "PASSWORD_BACKUP" > /home/Michael/.backup_pass
chmod 600 /home/Michael/.backup_pass

# Decrypt → extract
openssl enc -d -aes-256-cbc -pbkdf2 -in rt07-TANGGAL.tar.gz.enc -out rt07-TANGGAL.tar.gz -pass file:/home/Michael/.backup_pass
tar -xzf rt07-TANGGAL.tar.gz

# Restore ke MongoDB (struktur folder: TANGGAL/db-rt-07-unggul)
mongorestore --db db-rt-07-unggul --drop /home/Michael/restore/TANGGAL/db-rt-07-unggul

pm2 restart rt-backend
```

Cek cepat data masuk:

```bash
mongosh db-rt-07-unggul --eval 'db.users.countDocuments()'   # harus > 0
```

---

## Langkah 5 — Pindahkan file gambar (uploads & receipts)

**Backup Drive TIDAK berisi file gambar.** Kalau server lama masih bisa diakses:

```bash
# Jalankan dari server BARU (tarik dari server lama)
rsync -avz user@IP_LAMA:/var/www/rt-backend/uploads/   /var/www/rt-backend/uploads/
rsync -avz user@IP_LAMA:/var/www/rt-backend/receipts/  /var/www/rt-backend/receipts/
```

Kalau server lama sudah tidak bisa diakses sama sekali: lewati langkah ini. Data teks
(warga, transaksi, iuran) tetap lengkap dari Langkah 4; hanya gambar lama yang hilang
(link jadi 404). Aplikasi tetap berjalan normal.

---

## Langkah 6 — nginx + domain (biar warga bisa akses)

Buat config nginx (reverse proxy ke port 3000):

```bash
sudo nano /etc/nginx/sites-available/rt-backend
```

```nginx
server {
    listen 80;
    server_name domain-anda.com;      # ganti domain
    client_max_body_size 20M;         # izinkan upload gambar

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/rt-backend /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

**Pointing domain:** di panel DNS domain, ubah record **A** → arahkan ke **IP VPS baru**.
Propagasi DNS bisa 5 menit s/d beberapa jam.

**HTTPS (SSL) — disarankan:**

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d domain-anda.com
```

> ✅ **Setelah DNS mengarah ke IP baru dan nginx jalan, server sudah UP dan warga bisa
> pakai.** Langkah 7 & 8 di bawah boleh dikerjakan setelahnya (tidak menghalangi warga).

---

## Langkah 7 — Smoke test (pastikan benar-benar jalan)

```bash
# Dari server
curl -s http://localhost:3000/api/user | head -c 300    # harus balas data warga (JSON)

# Dari luar (ganti domain)
curl -s https://domain-anda.com/api/user | head -c 300
```

Cek juga dari HP/browser: buka website RT, pastikan daftar warga, inventaris, dan
transaksi tampil. Coba login sebagai admin (token tetap valid karena `SECRET` sama).

---

## Langkah 8 — Auto-backup MINGGUAN + BULANAN

Rancangan 3 lapis (makin aman):

| Lapis | Kapan | Isi | Lokasi | Retensi |
|---|---|---|---|---|
| Harian (lokal) | 02:00 tiap hari | DB saja | VPS (`/home/Michael/backups`) | 30 hari |
| **Mingguan (offsite)** | **Minggu 03:00** | **DB + uploads + receipts, terenkripsi** | **`gdrive:RT07-Backups/weekly/`** | **60 hari** |
| **Bulanan (offsite)** | **Tgl 1, 03:30** | **DB + uploads + receipts, terenkripsi** | **`gdrive:RT07-Backups/monthly/`** | **400 hari** |

### 8a. Siapkan folder & file password

```bash
mkdir -p /home/Michael/backups
# .backup_pass sudah dibuat di Langkah 4; kalau belum:
# echo "PASSWORD_BACKUP" > /home/Michael/.backup_pass && chmod 600 /home/Michael/.backup_pass
rclone mkdir gdrive:RT07-Backups/weekly
rclone mkdir gdrive:RT07-Backups/monthly
```

### 8b. Skrip offsite backup (DB + file gambar)

```bash
nano /home/Michael/offsite-backup.sh
```

```bash
#!/bin/bash
set -euo pipefail

LABEL="${1:-manual}"                 # weekly | monthly | manual
APP_DIR="/var/www/rt-backend"
BACKUP_ROOT="/home/Michael/backups"
PASS_FILE="/home/Michael/.backup_pass"
REMOTE="gdrive:RT07-Backups/$LABEL"
STAMP="$(date +%Y%m%d-%H%M)"
WORK="$BACKUP_ROOT/offsite-$LABEL-$STAMP"
ARCHIVE="$BACKUP_ROOT/rt07-$LABEL-$STAMP.tar.gz"
ENC="$ARCHIVE.enc"

# 1. Dump database baru (tidak bergantung cron harian)
mongodump --db db-rt-07-unggul --out "$WORK/db"

# 2. Ikutkan file gambar (TIDAK ada di mongodump)
mkdir -p "$WORK/files"
[ -d "$APP_DIR/uploads" ]  && cp -a "$APP_DIR/uploads"  "$WORK/files/"
[ -d "$APP_DIR/receipts" ] && cp -a "$APP_DIR/receipts" "$WORK/files/"

# 3. Compress → encrypt
tar -czf "$ARCHIVE" -C "$BACKUP_ROOT" "$(basename "$WORK")"
openssl enc -aes-256-cbc -pbkdf2 -salt -in "$ARCHIVE" -out "$ENC" -pass file:"$PASS_FILE"
rm -rf "$ARCHIVE" "$WORK"

# 4. Upload ke Drive
rclone copy "$ENC" "$REMOTE/"
rm -f "$ENC"

# 5. Retensi: hapus backup lama di Drive
case "$LABEL" in
  weekly)  rclone delete --min-age 60d  "$REMOTE/" ;;
  monthly) rclone delete --min-age 400d "$REMOTE/" ;;
esac

echo "[$(date)] offsite backup ($LABEL) selesai: $(basename "$ENC")"
```

```bash
chmod 700 /home/Michael/offsite-backup.sh

# Test manual dulu (WAJIB sebelum diserahkan ke cron)
bash /home/Michael/offsite-backup.sh weekly
rclone ls gdrive:RT07-Backups/weekly/     # harus muncul file .enc baru
```

### 8c. Pasang cron

```bash
crontab -e
```

```cron
# Harian — dump lokal untuk restore cepat (02:00)
0 2 * * * mongodump --db db-rt-07-unggul --out /home/Michael/backups/$(date +\%Y\%m\%d) >> /home/Michael/backup.log 2>&1

# Harian — hapus dump lokal > 30 hari (02:30). Hanya folder bertanggal.
30 2 * * * find /home/Michael/backups -maxdepth 1 -type d -name '[0-9]*' -mtime +30 -exec rm -rf {} \;

# MINGGUAN — offsite ke Drive, tiap Minggu 03:00
0 3 * * 0 /bin/bash /home/Michael/offsite-backup.sh weekly >> /home/Michael/backup-drive.log 2>&1

# BULANAN — offsite ke Drive, tanggal 1 jam 03:30
30 3 1 * * /bin/bash /home/Michael/offsite-backup.sh monthly >> /home/Michael/backup-drive.log 2>&1
```

Verifikasi: `crontab -l`

> **Restore dari backup format baru** (`weekly/` atau `monthly/`): sama seperti Langkah 4,
> tapi setelah di-extract struktur foldernya `offsite-LABEL-STAMP/db/db-rt-07-unggul`
> (untuk DB) dan `offsite-LABEL-STAMP/files/` (untuk gambar — salin balik ke
> `/var/www/rt-backend/`).

---

## ✅ Checklist cutover final

- [ ] Swap aktif (`free -h`)
- [ ] MongoDB jalan, cache dibatasi (`systemctl status mongod`)
- [ ] App jalan di PM2 (`pm2 status`), auto-start saat reboot (`pm2 startup` + `pm2 save`)
- [ ] `SECRET` di `.env` sama dengan server lama
- [ ] Data ter-restore (`db.users.countDocuments() > 0`)
- [ ] uploads/ & receipts/ tersalin (atau diterima hilang)
- [ ] nginx + SSL jalan, DNS A record → IP baru
- [ ] Smoke test dari luar OK (warga bisa akses)
- [ ] Backup mingguan & bulanan sudah dites manual & terpasang di cron
- [ ] Password `.backup_pass` tercatat di password manager
- [ ] Server lama baru dimatikan **setelah** server baru stabil beberapa hari

---

## 🆘 Kalau ada masalah

| Gejala | Kemungkinan | Solusi |
|---|---|---|
| Login warga/admin semua gagal | `SECRET` beda dari server lama | Samakan `SECRET` di `.env`, `pm2 restart rt-backend` |
| `npm run build` hang/mati | RAM habis | Pastikan swap aktif, atau build di laptop lalu rsync `dist/` |
| Gambar lama 404 | uploads/receipts belum disalin | Langkah 5, atau terima hilang kalau server lama mati |
| Website belum bisa diakses | DNS belum propagasi | Tunggu, cek `nslookup domain-anda.com` menunjuk IP baru |
| rclone upload berhenti tanpa error | shared client_id rclone di-retire (2026) | Bikin client_id sendiri — lihat [backup-drive-guide.md](backup-drive-guide.md) Bagian 3 |
| Server lambat/sering restart | RAM mepet | Pastikan `cacheSizeGB` MongoDB diset & `max_memory_restart` 450M |
