import { Prisma } from "@prisma/client";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function isPrismaKnownError(
  err: unknown,
  code?: string
): err is Prisma.PrismaClientKnownRequestError {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }
  return code ? err.code === code : true;
}

export function mapPrismaError(err: Prisma.PrismaClientKnownRequestError): AppError {
  switch (err.code) {
    case "P2002": {
      const target = Array.isArray(err.meta?.target)
        ? err.meta.target.join(", ")
        : String(err.meta?.target ?? "unique field");
      return new AppError(409, "CONFLICT", `Duplicate value violates unique constraint (${target}).`, {
        target: err.meta?.target,
      });
    }
    case "P2025":
      return new AppError(404, "NOT_FOUND", "The requested record was not found.");
    case "P2003":
      return new AppError(400, "INVALID_REFERENCE", "Referenced record does not exist.", {
        field: err.meta?.field_name,
      });
    case "P2034":
      return new AppError(409, "TRANSACTION_CONFLICT", "Concurrent update conflict. Please retry.");
    default:
      return new AppError(500, "DATABASE_ERROR", "A database error occurred.");
  }
}

export const TX_OPTIONS = {
  maxWait: 10000,
  timeout: 15000,
} as const;
