import { Response } from "express";
import multer from "multer";
import { ZodError } from "zod";

type Pagination = {
  totalPages: number;
  current: number;
  total: number;
};

export default {
  success(res: Response, data: any, message: string) {
    res.status(200).json({
      meta: {
        status: 200,
        message,
      },
      data,
    });
  },
  error(res: Response, error: unknown, message: string) {
    if (error instanceof ZodError) {
      const formattedErrors: Record<string, string> = {};
      error.issues.forEach((issue) => {
        if (issue.path.length > 0) {
          formattedErrors[issue.path.join(".")] = issue.message;
        }
      });

      return res.status(400).json({
        meta: {
          status: 400,
          message,
        },
        data: formattedErrors,
      });
    }

    // Error upload (mis. file > 2 MB) adalah kesalahan klien, bukan error server
    if (error instanceof multer.MulterError) {
      return res.status(400).json({
        meta: { status: 400, message: error.message },
        data: null,
      });
    }

    // Duplicate key MongoDB (username/email sudah ada) -> 409
    if ((error as any)?.code === 11000) {
      return res.status(409).json({
        meta: { status: 409, message: "Data sudah terdaftar (duplikat)" },
        data: null,
      });
    }

    // Pesan validasi yang kita tulis sendiri di controller (berupa string) aman ditampilkan
    if (typeof error === "string") {
      return res.status(500).json({
        meta: { status: 500, message },
        data: error,
      });
    }

    // Selain itu = error tak terduga (Mongoose, driver DB, bug kode, dll).
    // Detail lengkap hanya masuk log server; klien tidak boleh melihat stack/query/struktur DB.
    console.error(`[${message}]`, error);

    const isProduction = process.env.NODE_ENV === "production";
    res.status(500).json({
      meta: { status: 500, message },
      // Saat development detail tetap ditampilkan untuk memudahkan debug
      data: isProduction ? null : (error as any)?.message ?? String(error),
    });
  },
  unauthorized(res: Response, message: string = "unauthorized") {
    res.status(403).json({
      meta: {
        status: 403,
        message,
      },
      data: null,
    });
  },
  notFound(res: Response, message: string = "not found") {
    res.status(404).json({
      meta: {
        status: 404,
        message,
      },
      data: null,
    });
  },
  conflict(res: Response, message: string) {
    res.status(409).json({
      meta: {
        status: 409,
        message,
      },
      data: null,
    });
  },
  pagination(
    res: Response,
    data: any[],
    pagination: Pagination,
    message: string
  ) {
    res.status(200).json({
      meta: {
        status: 200,
        message,
      },
      data,
      pagination,
    });
  },
};
