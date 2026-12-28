import { Role } from "@prisma/client";

export interface AuthUser {
  id: string;
  role: Role;
  branchId: string | null;
  email: string;
  fullName: string;
  doctorId?: string;
  patientId?: string;
  mrn?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export {};
