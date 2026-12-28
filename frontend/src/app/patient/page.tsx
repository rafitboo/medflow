"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bell,
  CalendarPlus,
  FileText,
  Lock,
  Printer,
  Radio,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { ConflictBanner } from "@/components/ConflictBanner";
import { Modal } from "@/components/Modal";
import { StatusBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/Toast";
import { apiFetch, ApiError, generateIdempotencyKey } from "@/lib/api";
import { formatBdt, formatDate, formatDateTime } from "@/lib/format";
import type {
  Appointment,
  Branch,
  DoctorSession,
  LabOrder,
  NotificationItem,
  PatientHistory,
} from "@/lib/types";

export default function PatientPortalPage() {
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<"book" | "history" | "notifications">("book");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [sessions, setSessions] = useState<DoctorSession[]>([]);
  const [branchFilter, setBranchFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");

  const [history, setHistory] = useState<PatientHistory | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  const [bookingSessionId, setBookingSessionId] = useState<string | null>(null);
  const [bookingBanner, setBookingBanner] = useState<string | null>(null);
  const [lastBooked, setLastBooked] = useState<{
    sessionId: string;
    tokenNumber: number;
    slotTime: string | null;
    replay: boolean;
  } | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [printReport, setPrintReport] = useState<LabOrder | null>(null);

  // Per-session Idempotency-Key retained if a request fails and user retries; cleared on success
  const attemptKeysRef = useRef<Record<string, string>>({});

  const loadSessions = useCallback(async () => {
    const params = new URLSearchParams();
    if (branchFilter) params.set("branchId", branchFilter);
    if (dateFilter) params.set("date", dateFilter);
    const qs = params.toString();
    const { data } = await apiFetch<{ sessions: DoctorSession[] }>(
      `/api/sessions${qs ? `?${qs}` : ""}`
    );
    setSessions(data.sessions);
  }, [branchFilter, dateFilter]);

  const loadHistory = useCallback(async () => {
    if (!user?.mrn) return;
    const { data } = await apiFetch<PatientHistory>(`/api/patients/${user.mrn}/history`);
    setHistory(data);
  }, [user?.mrn]);

  const loadNotifications = useCallback(async () => {
    const { data } = await apiFetch<{ notifications: NotificationItem[] }>("/api/notifications");
    setNotifications(data.notifications);
  }, []);

  const refreshAll = useCallback(async () => {
    if (!user || user.role !== "PATIENT") return;
    setLoadingData(true);
    try {
      const [bRes] = await Promise.all([
        apiFetch<{ branches: Branch[] }>("/api/branches", { token: null }),
        loadSessions(),
        loadHistory(),
        loadNotifications(),
      ]);
      setBranches(bRes.data.branches);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to load patient data.", "error");
    } finally {
      setLoadingData(false);
    }
  }, [user, loadSessions, loadHistory, loadNotifications, showToast]);

  useEffect(() => {
    if (!authLoading && user?.role === "PATIENT") {
      void refreshAll();
    }
  }, [authLoading, user, refreshAll]);

  useEffect(() => {
    if (!authLoading && user?.role === "PATIENT") {
      void loadSessions();
    }
  }, [authLoading, user, branchFilter, dateFilter, loadSessions]);

  const handleBook = async (session: DoctorSession) => {
    setBookingBanner(null);
    setConflictMsg(null);
    setBookingSessionId(session.id);

    const key =
      attemptKeysRef.current[session.id] ||
      (attemptKeysRef.current[session.id] = generateIdempotencyKey("appt"));

    try {
      const { data, headers } = await apiFetch<{
        appointment: Appointment;
        idempotentReplay?: boolean;
      }>("/api/appointments", {
        method: "POST",
        idempotencyKey: key,
        body: { sessionId: session.id },
      });

      const replay = headers.get("x-idempotent-replay") === "true" || Boolean(data.idempotentReplay);
      delete attemptKeysRef.current[session.id];

      setLastBooked({
        sessionId: session.id,
        tokenNumber: data.appointment.tokenNumber,
        slotTime: data.appointment.slotTime,
        replay,
      });
      showToast(
        replay
          ? `Idempotent replay: Token #${data.appointment.tokenNumber}`
          : `Booked! Token #${data.appointment.tokenNumber}`,
        replay ? "info" : "success"
      );
      await Promise.all([loadSessions(), loadHistory(), loadNotifications()]);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          delete attemptKeysRef.current[session.id];
          setBookingBanner(err.message);
        }
        showToast(err.message, "error");
      } else {
        showToast("Booking failed. Retry will reuse your Idempotency-Key safely.", "error");
      }
    } finally {
      setBookingSessionId(null);
    }
  };

  const handleCancelAppointment = async (appt: Appointment) => {
    setConflictMsg(null);
    try {
      await apiFetch(`/api/appointments/${appt.id}/status`, {
        method: "PATCH",
        body: { status: "CANCELLED", version: appt.version, reason: "Cancelled by patient" },
      });
      showToast(`Token #${appt.tokenNumber} cancelled.`, "success");
      await Promise.all([loadSessions(), loadHistory()]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictMsg(err.message);
      } else {
        showToast(err instanceof ApiError ? err.message : "Could not cancel appointment.", "error");
      }
    }
  };

  if (authLoading) {
    return (
      <AppShell>
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading patient portal...
        </div>
      </AppShell>
    );
  }

  if (!user || user.role !== "PATIENT") {
    return (
      <AppShell>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
          <p className="text-base font-semibold text-amber-900">Patient Portal Access Required</p>
          <p className="text-sm text-amber-800 mt-1">
            Sign in with a PATIENT account (e.g. <code>patient1@medflow.local</code>) to access this portal.
          </p>
          <Link
            href="/login"
            className="mt-4 inline-flex rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Go to Sign In
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{user.fullName}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 font-mono font-semibold text-teal-800">
                MRN: {user.mrn || "—"}
              </span>
              {user.patientProfile?.phoneNormalized && (
                <span className="rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 font-mono text-slate-700">
                  {user.patientProfile.phoneNormalized}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={loadingData}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loadingData ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {conflictMsg && (
          <ConflictBanner
            message={conflictMsg}
            onReload={() => {
              setConflictMsg(null);
              void refreshAll();
            }}
            onDismiss={() => setConflictMsg(null)}
          />
        )}

        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {[
            { id: "book" as const, label: "Book Appointment", icon: CalendarPlus },
            { id: "history" as const, label: "Cross-Branch History & Reports", icon: FileText },
            { id: "notifications" as const, label: `Notifications (${notifications.length})`, icon: Bell },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                tab === id
                  ? "bg-teal-700 text-white shadow-sm"
                  : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        {tab === "book" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              {dateFilter && (
                <button
                  type="button"
                  onClick={() => setDateFilter("")}
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  Clear date
                </button>
              )}
            </div>

            {lastBooked && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-semibold">
                    {lastBooked.replay ? "Idempotent Replay Confirmed" : "Appointment Confirmed!"}
                  </span>{" "}
                  Token <span className="font-mono font-bold">#{lastBooked.tokenNumber}</span>
                  {lastBooked.slotTime ? ` · Est. slot ${lastBooked.slotTime}` : ""}
                </div>
                <Link
                  href={`/queue?session=${lastBooked.sessionId}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <Radio className="h-3.5 w-3.5" />
                  Watch Live Queue
                </Link>
              </div>
            )}

            {bookingBanner && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>{bookingBanner}</span>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              {sessions.length === 0 ? (
                <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                  No doctor sessions match your filter.
                </div>
              ) : (
                sessions.map((s) => {
                  const bookable =
                    (s.status === "OPEN" || s.status === "DELAYED") && s.remainingSlots > 0;
                  return (
                    <div
                      key={s.id}
                      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-semibold text-slate-900">
                              {s.doctor.user.fullName}
                            </h3>
                            <p className="text-xs text-slate-600">
                              {s.doctor.specialty} · {s.branch.code} ({s.branch.name})
                            </p>
                          </div>
                          <StatusBadge status={s.status} />
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600">
                          <div>
                            Date: <span className="font-semibold text-slate-800">{formatDate(s.sessionDate)}</span>
                          </div>
                          <div>
                            Time: <span className="font-semibold text-slate-800">{s.startTime}–{s.endTime}</span>
                          </div>
                          <div>
                            Fee:{" "}
                            <span className="font-semibold text-slate-800 tabular-nums">
                              {formatBdt(s.doctor.consultationFee)}
                            </span>
                          </div>
                          <div>
                            Slots:{" "}
                            <span className="font-semibold text-slate-800 tabular-nums">
                              {s.remainingSlots} left / {s.maxPatients}
                            </span>
                          </div>
                        </div>
                        {s.cancelReason && (
                          <p className="mt-2 rounded-lg bg-red-50 border border-red-200 px-2.5 py-1.5 text-xs text-red-700">
                            Cancelled: {s.cancelReason}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <Link
                          href={`/queue?session=${s.id}`}
                          className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1"
                        >
                          <Radio className="h-3.5 w-3.5" />
                          Live Queue
                        </Link>
                        <button
                          type="button"
                          disabled={!bookable || bookingSessionId === s.id}
                          onClick={() => void handleBook(s)}
                          className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-45"
                        >
                          {bookingSessionId === s.id
                            ? "Booking..."
                            : s.remainingSlots === 0
                              ? "Session Full"
                              : "Book Appointment"}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {tab === "history" && history && (
          <div className="space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900 mb-3">
                Appointments Across All Branches ({history.appointments.length})
              </h2>
              {history.appointments.length === 0 ? (
                <p className="text-sm text-slate-500">No appointments yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                        <th className="py-2 pr-3">Token</th>
                        <th className="py-2 pr-3">Branch</th>
                        <th className="py-2 pr-3">Doctor</th>
                        <th className="py-2 pr-3">Date / Slot</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {history.appointments.map((a) => (
                        <tr key={a.id}>
                          <td className="py-3 pr-3 font-mono font-bold tabular-nums">
                            #{a.tokenNumber}
                          </td>
                          <td className="py-3 pr-3 text-xs">{a.branch.code}</td>
                          <td className="py-3 pr-3">
                            <p className="font-medium text-slate-900">{a.session.doctor.user.fullName}</p>
                            <p className="text-xs text-slate-500">{a.session.doctor.specialty}</p>
                          </td>
                          <td className="py-3 pr-3 text-xs text-slate-600">
                            {formatDate(a.session.sessionDate)} · {a.slotTime || a.session.startTime}
                          </td>
                          <td className="py-3 pr-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <StatusBadge status={a.status} />
                              {a.priorityReschedule && (
                                <span className="rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                  Priority Reschedule
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 text-right">
                            {a.status === "CONFIRMED" && (
                              <button
                                type="button"
                                onClick={() => void handleCancelAppointment(a)}
                                className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                              >
                                Cancel
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900 mb-3">
                Diagnostic Lab Reports ({history.labOrders.length})
              </h2>
              {history.labOrders.length === 0 ? (
                <p className="text-sm text-slate-500">No lab orders yet.</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {history.labOrders.map((order) => (
                    <div
                      key={order.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-mono text-xs text-slate-500">{order.sampleBarcode}</p>
                            <h3 className="font-semibold text-slate-900">{order.test.name}</h3>
                            <p className="text-xs text-slate-600">
                              {order.test.department} · {order.branch.code}
                            </p>
                          </div>
                          <StatusBadge status={order.status} />
                        </div>
                      </div>
                      {order.status === "APPROVED_PUBLISHED" ? (
                        <button
                          type="button"
                          onClick={() => setPrintReport(order)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          View / Print Report
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-500">
                          <Lock className="h-3.5 w-3.5" />
                          Locked — Pending Pathologist Approval
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900 mb-3">
                Invoices ({history.invoices.length})
              </h2>
              {history.invoices.length === 0 ? (
                <p className="text-sm text-slate-500">No invoices yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                        <th className="py-2 pr-3">Type</th>
                        <th className="py-2 pr-3">Branch</th>
                        <th className="py-2 pr-3 text-right">Subtotal</th>
                        <th className="py-2 pr-3 text-right">Discount</th>
                        <th className="py-2 pr-3 text-right">Paid</th>
                        <th className="py-2 pr-3 text-right">Balance Due</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {history.invoices.map((inv) => {
                        const bal = Number(inv.totalDue) - Number(inv.paidAmount);
                        return (
                          <tr key={inv.id}>
                            <td className="py-2.5 pr-3 text-xs font-medium">{inv.referenceType}</td>
                            <td className="py-2.5 pr-3 text-xs">{inv.branch.code}</td>
                            <td className="py-2.5 pr-3 text-right">{formatBdt(inv.subtotal)}</td>
                            <td className="py-2.5 pr-3 text-right">{formatBdt(inv.discount)}</td>
                            <td className="py-2.5 pr-3 text-right">{formatBdt(inv.paidAmount)}</td>
                            <td className="py-2.5 pr-3 text-right font-semibold">{formatBdt(bal)}</td>
                            <td className="py-2.5">
                              <StatusBadge status={inv.status} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {tab === "notifications" && (
          <div className="space-y-3">
            {notifications.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                No notifications yet.
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-teal-50 border border-teal-200 px-2 py-0.5 text-[10px] font-bold text-teal-800">
                        {n.channel}
                      </span>
                      <span className="text-xs font-semibold text-slate-800">
                        {n.eventType.replaceAll("_", " ")}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500">{formatDateTime(n.createdAt)}</span>
                  </div>
                  <p className="mt-2 text-sm text-slate-700">
                    {String(n.payloadJson?.message ?? JSON.stringify(n.payloadJson))}
                  </p>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <Modal
        open={Boolean(printReport)}
        onClose={() => setPrintReport(null)}
        title="Published Diagnostic Lab Report"
        subtitle={printReport ? `${printReport.sampleBarcode} · ${printReport.branch.name}` : undefined}
        printable
      >
        {printReport && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <div>
                <p className="text-slate-500">Patient</p>
                <p className="font-semibold text-slate-900">{user.fullName}</p>
              </div>
              <div>
                <p className="text-slate-500">MRN</p>
                <p className="font-mono font-semibold text-slate-900">{user.mrn}</p>
              </div>
              <div>
                <p className="text-slate-500">Test</p>
                <p className="font-semibold text-slate-900">
                  {printReport.test.name} ({printReport.test.code})
                </p>
              </div>
              <div>
                <p className="text-slate-500">Published</p>
                <p className="font-semibold text-slate-900">
                  {formatDateTime(printReport.publishedAt)}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Parameter</th>
                    <th className="px-4 py-2.5">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {Object.entries(printReport.resultPayload ?? {}).map(([k, v]) => (
                    <tr key={k}>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{k}</td>
                      <td className="px-4 py-2.5 text-slate-700">{String(v)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="no-print flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Report
              </button>
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
