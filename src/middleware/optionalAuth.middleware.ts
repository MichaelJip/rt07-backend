import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { resolveActiveUser } from "../utils/authUser";
import { getUserData } from "../utils/jwt";
import { IReqUser } from "../utils/interface";
import response from "../utils/response";

// Auth opsional: tanpa header Authorization request tetap lanjut (publik).
// Jika header ada tapi token tidak valid -> 403. Jika valid -> req.user terisi.
export default async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const auth = req.headers.authorization;
  if (!auth) return next();

  const [prefix, token] = auth.split(" ");
  if (!(prefix === "Bearer" && token)) return next();

  try {
    const user = await resolveActiveUser(getUserData(token));
    if (!user) {
      return response.unauthorized(res, "Account is no longer active");
    }
    (req as IReqUser).user = user;
    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return response.unauthorized(res, "Token expired");
    }
    return response.unauthorized(res, "Invalid token");
  }
};
