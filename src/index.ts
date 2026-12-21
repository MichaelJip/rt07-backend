import connect from "./utils/database";
import express from "express";
import cors from "cors";
import { apiLimiter } from "./middleware/rateLimit.middleware";
import router from "./routes/api";
import errorMiddleware from "./middleware/error.middleware";
import { startMonthlyIuranGeneration } from "./config/generateIuran";
import path from "path";

async function init() {
  try {
    const result = await connect();
    console.log("database status: ", result);

    //Express
    const app = express();
    const PORT = Number(process.env.PORT) || 3000;

    // Di belakang nginx: ambil IP asli klien dari X-Forwarded-For. Tanpa ini semua
    // pengunjung terlihat berasal dari IP nginx dan rate limit menghitung semuanya sebagai satu orang.
    app.set("trust proxy", 1);

    //Middleware
    // CORS_ORIGINS="https://domain-web.com,https://admin.domain.com" (pisah koma).
    // Kosong = semua origin diizinkan (perilaku lama). Aplikasi mobile tidak terpengaruh CORS.
    const allowedOrigins = (process.env.CORS_ORIGINS || "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean);
    app.use(cors(allowedOrigins.length > 0 ? { origin: allowedOrigins } : undefined));
    console.log(
      allowedOrigins.length > 0
        ? `CORS dibatasi ke: ${allowedOrigins.join(", ")}`
        : "CORS: semua origin diizinkan (CORS_ORIGINS kosong)"
    );
    app.use(express.json());
    app.get("/", (req, res) => {
      res.status(200).json({
        message: "server is up",
        data: null,
      });
    });

    //API
    app.use("/api", apiLimiter, router);

    // serve static files
    app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));
    app.use("/receipts", express.static(path.join(process.cwd(), "receipts")));

    app.use(errorMiddleware.serverRoute());
    app.use(errorMiddleware.serverError());
    startMonthlyIuranGeneration();

    app.listen(PORT, () => {
      console.log(`Server is up at PORT ${PORT}`);
    });
  } catch (error) {
    console.log(error);
  }
}
init();
