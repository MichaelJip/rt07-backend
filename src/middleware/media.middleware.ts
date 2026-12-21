import multer from "multer";
import path from "path";

const IMAGE_EXT = [".jpg", ".jpeg", ".png", ".webp"];
const IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"];
const EXCEL_EXT = [".xlsx"];
const EXCEL_MIME = [
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream", // beberapa browser/OS mengirim .xlsx sebagai ini
];

const storage = multer.diskStorage({
  destination: path.join(process.cwd(), "uploads"),
  filename: (req, file, cb) => {
    const unique = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, unique + path.extname(file.originalname).toLowerCase());
  },
});

// Whitelist tipe file. Field "file" = import Excel (.xlsx), selain itu = gambar.
// Mencegah upload .html/.svg/.js yang bisa dieksekusi browser lewat /uploads (stored XSS).
const fileFilter: multer.Options["fileFilter"] = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  const isExcelField = file.fieldname === "file";
  const okExt = (isExcelField ? EXCEL_EXT : IMAGE_EXT).includes(ext);
  const okMime = (isExcelField ? EXCEL_MIME : IMAGE_MIME).includes(file.mimetype);

  if (okExt && okMime) return cb(null, true);

  const err: any = new Error(
    isExcelField
      ? "File harus berformat .xlsx"
      : "File harus berupa gambar (jpg, jpeg, png, webp)"
  );
  err.status = 400;
  err.expose = true; // pesan aman ditampilkan ke klien
  cb(err);
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 2 * 1024 * 1024 },
});

export default {
  single(fieldName: string) {
    return upload.single(fieldName);
  },
  any() {
    return upload.any();
  },
};
