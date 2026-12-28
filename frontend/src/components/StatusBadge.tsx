import React from "react";

const STATUS_STYLES: Record<string, string> = {
  // Sessions
  OPEN: "bg-emerald-50 text-emerald-700 border-emerald-200",
  DELAYED: "bg-amber-50 text-amber-800 border-amber-200",
  // Appointments
  CONFIRMED: "bg-sky-50 text-sky-700 border-sky-200",
  CHECKED_IN: "bg-indigo-50 text-indigo-700 border-indigo-200",
  IN_CONSULTATION: "bg-teal-50 text-teal-800 border-teal-300",
  COMPLETED: "bg-slate-100 text-slate-700 border-slate-200",
  NO_SHOW: "bg-orange-50 text-orange-700 border-orange-200",
  CANCELLED: "bg-red-50 text-red-700 border-red-200",
  // Lab Orders
  ORDERED: "bg-slate-100 text-slate-700 border-slate-200",
  SAMPLE_COLLECTED: "bg-sky-50 text-sky-700 border-sky-200",
  IN_PROCESSING: "bg-indigo-50 text-indigo-700 border-indigo-200",
  PENDING_REVIEW: "bg-amber-50 text-amber-800 border-amber-200",
  APPROVED_PUBLISHED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REJECTED: "bg-red-50 text-red-700 border-red-200",
  // Invoices
  UNPAID: "bg-red-50 text-red-700 border-red-200",
  PARTIAL: "bg-amber-50 text-amber-800 border-amber-200",
  PAID: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REFUNDED: "bg-purple-50 text-purple-700 border-purple-200",
};

export function StatusBadge({ status, className = "" }: { status: string; className?: string }) {
  const style = STATUS_STYLES[status] ?? "bg-slate-100 text-slate-700 border-slate-200";
  const label = status.replaceAll("_", " ");
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide whitespace-nowrap ${style} ${className}`}
    >
      {label}
    </span>
  );
}
