import { NextFunction, Request, Response } from "express";
import response from "../utils/response";

export default {
  serverRoute() {
    return (req: Request, res: Response, next: NextFunction) => {
      response.notFound(res, "route not found");
    };
  },
  serverError() {
    return (err: any, req: Request, res: Response, next: NextFunction) => {
      // Kesalahan klien dari middleware (mis. JSON body rusak) membawa status 4xx
      const status = err?.status ?? err?.statusCode;
      if (status >= 400 && status < 500) {
        res.status(status).json({
          // Pesan hanya ditampilkan jika sengaja ditandai aman (err.expose)
          meta: { status, message: err.expose ? err.message : "bad request" },
          data: null,
        });
        return;
      }
      // Pesan generik: jangan bocorkan err.message ke klien (detail ada di log server)
      response.error(res, err, "internal server error");
    };
  },
};
