import { NextFunction, Request, Response } from "express";
import response from "../utils/response";
import { getUserData } from "../utils/jwt";
import { IReqUser } from "../utils/interface";
import jwt from "jsonwebtoken";
import { resolveActiveUser } from "../utils/authUser";

export default async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const auth = req.headers.authorization;

  if (!auth) {
    return response.unauthorized(res, "Authorization header missing");
  }

  const [prefix, accessToken] = auth.split(" ");

  if (!(prefix === "Bearer" && accessToken)) {
    return response.unauthorized(res, "Invalid authorization format");
  }

  try {
    const tokenUser = getUserData(accessToken);
    const user = await resolveActiveUser(tokenUser);
    if (!user) {
      return response.unauthorized(res, "Account is no longer active");
    }
    (req as IReqUser).user = user;
    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return response.unauthorized(res, "Token expired");
    }

    if (error instanceof jwt.JsonWebTokenError) {
      return response.unauthorized(res, "Invalid token");
    }

    return response.unauthorized(res, "Authentication failed");
  }
};
