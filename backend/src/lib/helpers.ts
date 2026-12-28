import crypto from "crypto";
import { NextFunction, Request, RequestHandler, Response } from "express";

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function generateMrn(): string {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomInt(100000, 999999);
  return `MED-${year}-${suffix}`;
}

export function parseUtcDateOnly(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

export function computeSlotTime(startTime: string, tokenNumber: number, avgConsultMins: number): string {
  const [hStr, mStr] = startTime.split(":");
  const startHours = Number(hStr);
  const startMinutes = Number(mStr);
  if (Number.isNaN(startHours) || Number.isNaN(startMinutes)) {
    return startTime;
  }
  const totalMins = startHours * 60 + startMinutes + Math.max(0, tokenNumber - 1) * avgConsultMins;
  const wrapped = ((totalMins % 1440) + 1440) % 1440;
  const hh = String(Math.floor(wrapped / 60)).padStart(2, "0");
  const mm = String(wrapped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}
