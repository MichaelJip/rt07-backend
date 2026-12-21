import { rateLimit } from "express-rate-limit";

const tooMany = (message: string) => ({
  meta: { status: 429, message },
  data: null,
});

// Login: ketat. Hanya percobaan GAGAL yang dihitung (skipSuccessfulRequests),
// jadi admin yang login normal tidak pernah terkena batas.
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany("Terlalu banyak percobaan login. Coba lagi dalam 15 menit."),
});

// Seluruh API: longgar, hanya untuk menahan flood/scraping dari satu IP.
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany("Terlalu banyak request. Coba lagi sebentar."),
});
