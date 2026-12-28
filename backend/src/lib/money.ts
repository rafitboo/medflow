import { Prisma } from "@prisma/client";
import { AppError } from "./errors";

export function toCents(value: Prisma.Decimal | number | string): number {
  const num = value instanceof Prisma.Decimal ? value.toNumber() : Number(value);
  if (!Number.isFinite(num)) {
    throw new AppError(400, "INVALID_AMOUNT", "Monetary amount must be a finite number.");
  }
  return Math.round(num * 100);
}

export function fromCents(cents: number): Prisma.Decimal {
  return new Prisma.Decimal((cents / 100).toFixed(2));
}

export function toMoneyNumber(value: Prisma.Decimal | number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const num = value instanceof Prisma.Decimal ? value.toNumber() : Number(value);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
}

export function hasAtMostTwoDecimals(amount: number): boolean {
  return Math.abs(Math.round(amount * 100) - amount * 100) < 1e-9;
}
