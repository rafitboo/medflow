import { AppError } from "./errors";

/**
 * Normalizes Bangladesh mobile phone numbers into E.164 format (+8801XXXXXXXXX).
 * Accepts forms such as "01712345678", "8801712345678", "+880 1712-345678".
 */
export function normalizePhone(raw: string): string {
  if (typeof raw !== "string") {
    throw new AppError(400, "INVALID_PHONE", "Phone number must be a string.");
  }

  const cleaned = raw.replace(/[\s\-()]/g, "");
  if (!cleaned) {
    throw new AppError(400, "INVALID_PHONE", "Phone number is required.");
  }

  let digits = cleaned.startsWith("+") ? cleaned.slice(1) : cleaned;
  if (!/^\d+$/.test(digits)) {
    throw new AppError(400, "INVALID_PHONE", "Phone number contains invalid characters.");
  }

  if (digits.startsWith("01") && digits.length === 11) {
    digits = `880${digits.slice(1)}`;
  } else if (digits.startsWith("1") && digits.length === 10) {
    digits = `880${digits}`;
  } else if (!digits.startsWith("8801") || digits.length !== 13) {
    throw new AppError(
      400,
      "INVALID_PHONE",
      "Phone number must be a valid Bangladesh mobile number (e.g. 017XXXXXXXX or +88017XXXXXXXX)."
    );
  }

  return `+${digits}`;
}
