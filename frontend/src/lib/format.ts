import type { Role } from "./types";

export function formatBdt(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return "৳0.00";
  const abs = Math.abs(num);
  const formatted = abs.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-৳${formatted}` : `৳${formatted}`;
}

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00.000Z` : dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function formatDateTime(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function getRoleHomeRoute(role: Role): string {
  switch (role) {
    case "ADMIN":
      return "/admin";
    case "DOCTOR":
      return "/doctor";
    case "RECEPTIONIST":
      return "/reception";
    case "LAB_TECH":
    case "PATHOLOGIST":
      return "/lab";
    case "PATIENT":
      return "/patient";
  }
}

export function formatRoleLabel(role: Role): string {
  switch (role) {
    case "ADMIN":
      return "Admin";
    case "DOCTOR":
      return "Doctor";
    case "RECEPTIONIST":
      return "Reception";
    case "LAB_TECH":
      return "Lab Tech";
    case "PATHOLOGIST":
      return "Pathologist";
    case "PATIENT":
      return "Patient";
  }
}
