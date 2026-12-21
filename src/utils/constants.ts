export enum ROLES {
  ADMIN = "admin",
  RT = "rt",
  RW = "rw",
  BENDAHARA = "bendahara",
  SEKRETARIS = "sekretaris",
  SATPAM = "satpam",
  WARGA = "warga",
}

export enum IURAN_STATUS {
  UNPAID = "unpaid",
  PENDING = "pending",
  PAID = "paid",
  REJECTED = "rejected",
}

export enum USER_STATUS {
  ACTIVE = "active",
  INACTIVE = "inactive", // Rumah kosong
  AWAY = "away", // Sedang pergi sementara
  MOVED = "moved", // Pindah - akun dinonaktifkan, iuran tidak dibuat
}

// Iuran bulanan per warga (Rupiah). Ubah di sini jika nominal berubah.
export const IURAN_AMOUNT = 50000;
