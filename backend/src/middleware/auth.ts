import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { Role } from "@prisma/client";
import { env } from "../lib/env";
import { AppError } from "../lib/errors";
import { prisma } from "../lib/prisma";
import { AuthUser } from "../types/express";

interface JwtPayload {
  sub: string;
  role: Role;
  email: string;
}

export function signToken(user: { id: string; role: Role; email: string }): string {
  return jwt.sign(
    { sub: user.id, role: user.role, email: user.email },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"] }
  );
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new AppError(401, "UNAUTHORIZED", "Missing or invalid Authorization header.");
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      throw new AppError(401, "UNAUTHORIZED", "Bearer token is empty.");
    }

    let decoded: JwtPayload;
    try {
      decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    } catch {
      throw new AppError(401, "UNAUTHORIZED", "Invalid or expired authentication token.");
    }

    if (!decoded?.sub) {
      throw new AppError(401, "UNAUTHORIZED", "Malformed authentication token.");
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      select: {
        id: true,
        role: true,
        branchId: true,
        email: true,
        fullName: true,
        doctorProfile: { select: { id: true } },
        patientProfile: { select: { id: true, mrn: true } },
      },
    });

    if (!user) {
      throw new AppError(401, "UNAUTHORIZED", "User account no longer exists.");
    }

    const authUser: AuthUser = {
      id: user.id,
      role: user.role,
      branchId: user.branchId,
      email: user.email,
      fullName: user.fullName,
      doctorId: user.doctorProfile?.id,
      patientId: user.patientProfile?.id,
      mrn: user.patientProfile?.mrn,
    };

    req.user = authUser;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRoles(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError(401, "UNAUTHORIZED", "Authentication required."));
    }
    if (!roles.includes(req.user.role)) {
      return next(
        new AppError(403, "FORBIDDEN", `Access denied. Required role(s): ${roles.join(", ")}.`)
      );
    }
    next();
  };
}
