import dotenv from "dotenv";

dotenv.config();

//Database
export const DATABASE_URL: string = process.env.DATABASE_URL || "";
export const SECRET: string = process.env.SECRET || "";

// Fail fast: lebih baik server berhenti dengan pesan jelas saat start daripada jalan
// setengah rusak (SECRET kosong = token/hash password tidak aman; DATABASE_URL kosong = tidak bisa konek).
const missing = [
  ["DATABASE_URL", DATABASE_URL],
  ["SECRET", SECRET],
]
  .filter(([, value]) => !value)
  .map(([name]) => name);

if (missing.length > 0) {
  console.error(
    `[env] Variabel wajib belum diisi di .env: ${missing.join(", ")}. Server dihentikan.`
  );
  process.exit(1);
}
