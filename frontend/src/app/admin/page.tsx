"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Clock,
  Plus,
  RefreshCw,
  ScrollText,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { ConflictBanner } from "@/components/ConflictBanner";
import { Modal } from "@/components/Modal";
import { StatusBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/Toast";
import { apiFetch, ApiError } from "@/lib/api";
import { formatBdt, formatDate, formatDateTime } from "@/lib/format";
import type {
  AnalyticsOverview,
  AuditLog,
  Branch,
  Doctor,
  DoctorSession,
  Pagination,
} from "@/lib/types";

export default function AdminDashboardPage() {
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<"analytics" | "sessions" | "audit">("analytics");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [branchFilter, setBranchFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [sessions, setSessions] = useState<DoctorSession[]>([]);
  const [createSessionOpen, setCreateSessionOpen] = useState(false);
  const [sessionForm, setSessionForm] = useState({
    doctorId: "",
    branchId: "",
    sessionDate: "",
    startTime: "10:00",
    endTime: "14:00",
    maxPatients: 12,
  });
  const [cancelTarget, setCancelTarget] = useState<DoctorSession | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditPagination, setAuditPagination] = useState<Pagination | null>(null);
  const [auditEntityFilter, setAuditEntityFilter] = useState("");
  const [auditRoleFilter, setAuditRoleFilter] = useState("");
  const [auditActionFilter, setAuditActionFilter] = useState("");
  const [auditPage, setAuditPage] = useState(1);
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);

  const loadAnalytics = useCallback(async () => {
    const params = new URLSearchParams();
    if (branchFilter) params.set("branchId", branchFilter);
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    const { data } = await apiFetch<AnalyticsOverview>(
      `/api/analytics/overview${params.toString() ? `?${params}` : ""}`
    );
    setAnalytics(data);
  }, [branchFilter, dateFrom, dateTo]);

  const loadSessions = useCallback(async () => {
    const { data } = await apiFetch<{ sessions: DoctorSession[] }>("/api/sessions");
    setSessions(data.sessions);
  }, []);

  const loadAudit = useCallback(async () => {
    const params = new URLSearchParams({ page: String(auditPage), limit: "20" });
    if (auditEntityFilter) params.set("entityType", auditEntityFilter);
    if (auditRoleFilter) params.set("actorRole", auditRoleFilter);
    if (auditActionFilter.trim()) params.set("action", auditActionFilter.trim());
    const { data } = await apiFetch<{ auditLogs: AuditLog[]; pagination: Pagination }>(
      `/api/audit-logs?${params}`
    );
    setAuditLogs(data.auditLogs);
    setAuditPagination(data.pagination);
  }, [auditPage, auditEntityFilter, auditRoleFilter, auditActionFilter]);

  const refreshAll = useCallback(async () => {
    if (user?.role !== "ADMIN") return;
    setLoading(true);
    try {
      const [bRes, dRes] = await Promise.all([
        apiFetch<{ branches: Branch[] }>("/api/branches", { token: null }),
        apiFetch<{ doctors: Doctor[] }>("/api/doctors", { token: null }),
        loadAnalytics(),
        loadSessions(),
        loadAudit(),
      ]);
      setBranches(bRes.data.branches);
      setDoctors(dRes.data.doctors);
      setSessionForm((prev) => ({
        ...prev,
        branchId: prev.branchId || bRes.data.branches[0]?.id || "",
        doctorId: prev.doctorId || dRes.data.doctors[0]?.id || "",
        sessionDate: prev.sessionDate || new Date().toISOString().slice(0, 10),
      }));
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to load admin dashboard.", "error");
    } finally {
      setLoading(false);
    }
  }, [user?.role, loadAnalytics, loadSessions, loadAudit, showToast]);

  useEffect(() => {
    if (!authLoading && user?.role === "ADMIN") {
      void refreshAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id]);

  useEffect(() => {
    if (!authLoading && user?.role === "ADMIN") {
      void loadAnalytics();
    }
  }, [authLoading, user?.role, branchFilter, dateFrom, dateTo, loadAnalytics]);

  useEffect(() => {
    if (!authLoading && user?.role === "ADMIN") {
      void loadAudit();
    }
  }, [authLoading, user?.role, auditPage, auditEntityFilter, auditRoleFilter, loadAudit]);

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/sessions", {
        method: "POST",
        body: {
          ...sessionForm,
          maxPatients: Number(sessionForm.maxPatients),
        },
      });
      showToast("Doctor session created.", "success");
      setCreateSessionOpen(false);
      await Promise.all([loadSessions(), loadAnalytics(), loadAudit()]);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to create session.", "error");
    }
  };

  const handleMarkDelayed = async (s: DoctorSession) => {
    setConflictMsg(null);
    try {
      await apiFetch(`/api/sessions/${s.id}/status`, {
        method: "PATCH",
        body: { version: s.version, status: "DELAYED", reason: "Schedule delay from Admin Ops." },
      });
      showToast("Session marked DELAYED.", "success");
      await Promise.all([loadSessions(), loadAudit()]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictMsg(err.message);
      } else {
        showToast(err instanceof ApiError ? err.message : "Update failed.", "error");
      }
    }
  };

  const handleEmergencyCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setConflictMsg(null);
    try {
      const { data } = await apiFetch<{ affectedCount: number }>(
        `/api/sessions/${cancelTarget.id}/cancel`,
        {
          method: "POST",
          body: { reason: cancelReason, version: cancelTarget.version },
        }
      );
      showToast(`Cancelled atomically. ${data.affectedCount} appointment(s) flagged.`, "success");
      setCancelTarget(null);
      setCancelReason("");
      await Promise.all([loadSessions(), loadAnalytics(), loadAudit()]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictMsg(err.message);
        setCancelTarget(null);
      } else {
        showToast(err instanceof ApiError ? err.message : "Cancel failed.", "error");
      }
    }
  };

  if (authLoading) {
    return (
      <AppShell>
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading admin dashboard...
        </div>
      </AppShell>
    );
  }

  if (!user || user.role !== "ADMIN") {
    return (
      <AppShell>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
          <p className="text-base font-semibold text-amber-900">Admin Access Required</p>
          <p className="text-sm text-amber-800 mt-1">
            Sign in with <code>admin@medflow.local</code> to access analytics and audit logs.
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

  const maxApptStatus = analytics
    ? Math.max(1, ...Object.values(analytics.appointmentsByStatus))
    : 1;
  const maxLabStatus = analytics
    ? Math.max(1, ...Object.values(analytics.labOrdersByStatus))
    : 1;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Admin Operations &amp; Analytics</h1>
            <p className="text-sm text-slate-600">
              Multi-branch KPIs, session scheduling, emergency cancel ops, and append-only audit trail.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refreshAll()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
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
            { id: "analytics" as const, label: "Executive Analytics", icon: BarChart3 },
            { id: "sessions" as const, label: "Sessions & Ops", icon: CalendarClock },
            { id: "audit" as const, label: "Audit Log (Append-Only)", icon: ScrollText },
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

        {tab === "analytics" && analytics && (
          <div className="space-y-6">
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
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              {(branchFilter || dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setBranchFilter("");
                    setDateFrom("");
                    setDateTo("");
                  }}
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: "Total Appointments", value: String(analytics.summary.totalAppointments), sub: `${analytics.summary.cancelledAppointments} cancelled` },
                { label: "Active Sessions", value: String(analytics.summary.activeSessions), sub: `${analytics.summary.cancelledSessions} cancelled` },
                { label: "Pending Lab Reports", value: String(analytics.summary.pendingLabOrders), sub: `${analytics.summary.publishedLabOrders} published` },
                { label: "Avg Est. Wait", value: `${analytics.summary.avgEstimatedWaitMins} min`, sub: "Across active sessions" },
                { label: "Net Billed", value: formatBdt(analytics.summary.totalBilled), sub: `Discounts: ${formatBdt(analytics.summary.totalDiscounts)}` },
                { label: "Collected", value: formatBdt(analytics.summary.totalCollected), sub: "Total paid ledger", accent: "text-emerald-700" },
                { label: "Total Refunded", value: formatBdt(analytics.summary.totalRefunded), sub: "Negative ledger rows", accent: "text-purple-700" },
                { label: "Outstanding Balance", value: formatBdt(analytics.summary.outstandingBalance), sub: "Remaining receivable", accent: "text-amber-700" },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {kpi.label}
                  </p>
                  <p className={`mt-2 text-2xl font-bold tabular-nums ${kpi.accent ?? "text-slate-900"}`}>
                    {kpi.value}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{kpi.sub}</p>
                </div>
              ))}
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="text-base font-semibold text-slate-900 mb-4">Appointments by Status</h2>
                <div className="space-y-3">
                  {Object.keys(analytics.appointmentsByStatus).length === 0 ? (
                    <p className="text-sm text-slate-500">No appointment data.</p>
                  ) : (
                    Object.entries(analytics.appointmentsByStatus).map(([status, count]) => (
                      <div key={status} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-slate-700">{status.replaceAll("_", " ")}</span>
                          <span className="font-mono font-bold tabular-nums">{count}</span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-teal-600"
                            style={{ width: `${(count / maxApptStatus) * 100}%` }}
                          />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="text-base font-semibold text-slate-900 mb-4">Lab Orders by Status</h2>
                <div className="space-y-3">
                  {Object.keys(analytics.labOrdersByStatus).length === 0 ? (
                    <p className="text-sm text-slate-500">No lab order data.</p>
                  ) : (
                    Object.entries(analytics.labOrdersByStatus).map(([status, count]) => (
                      <div key={status} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-slate-700">{status.replaceAll("_", " ")}</span>
                          <span className="font-mono font-bold tabular-nums">{count}</span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-indigo-600"
                            style={{ width: `${(count / maxLabStatus) * 100}%` }}
                          />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900 mb-4">Branch Performance</h2>
              <div className="grid gap-4 md:grid-cols-2">
                {analytics.branchBreakdown.map((b) => {
                  const pct = b.totalBilled > 0 ? Math.min(100, (b.totalCollected / b.totalBilled) * 100) : 0;
                  return (
                    <div key={b.branchId} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-semibold text-slate-900">{b.branchName}</p>
                          <p className="text-xs text-slate-500 font-mono">{b.branchCode}</p>
                        </div>
                        <span className="text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-full px-2.5 py-0.5">
                          {b.activeSessions} active session(s)
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-xs pt-1 tabular-nums">
                        <div>
                          <p className="text-slate-500">Appointments</p>
                          <p className="font-bold text-slate-900">{b.appointmentsCount}</p>
                        </div>
                        <div>
                          <p className="text-slate-500">Pending Labs</p>
                          <p className="font-bold text-slate-900">{b.pendingReports}</p>
                        </div>
                        <div>
                          <p className="text-slate-500">Outstanding</p>
                          <p className="font-bold text-amber-700">{formatBdt(b.outstandingBalance)}</p>
                        </div>
                      </div>
                      <div className="pt-1">
                        <div className="flex justify-between text-[11px] text-slate-600 mb-1 tabular-nums">
                          <span>Collected {formatBdt(b.totalCollected)}</span>
                          <span>Billed {formatBdt(b.totalBilled)}</span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm overflow-x-auto">
              <h2 className="text-base font-semibold text-slate-900 mb-3">Doctor Activity</h2>
              <table className="w-full text-sm">
                <thead className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Doctor</th>
                    <th className="py-2 pr-3">Specialty</th>
                    <th className="py-2 pr-3 text-right">Sessions</th>
                    <th className="py-2 pr-3 text-right">Cancelled</th>
                    <th className="py-2 text-right">Active Bookings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {analytics.doctorActivity.map((d) => (
                    <tr key={d.doctorId}>
                      <td className="py-2.5 pr-3 font-medium text-slate-900">{d.doctorName}</td>
                      <td className="py-2.5 pr-3 text-xs text-slate-600">{d.specialty}</td>
                      <td className="py-2.5 pr-3 text-right">{d.sessionsCount}</td>
                      <td className="py-2.5 pr-3 text-right text-red-700">{d.cancelledSessions}</td>
                      <td className="py-2.5 text-right font-semibold">{d.activeBookings}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "sessions" && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setCreateSessionOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Plus className="h-4 w-4" />
                Create Doctor Session
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Doctor</th>
                    <th className="px-4 py-3">Branch</th>
                    <th className="px-4 py-3">Date / Time</th>
                    <th className="px-4 py-3">Booked</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Ops</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sessions.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{s.doctor.user.fullName}</p>
                        <p className="text-xs text-slate-500">{s.doctor.specialty}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">{s.branch.code}</td>
                      <td className="px-4 py-3 text-xs tabular-nums">
                        {formatDate(s.sessionDate)} · {s.startTime}–{s.endTime}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums">
                        {s.bookedCount}/{s.maxPatients} (v{s.version})
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={s.status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        {(s.status === "OPEN" || s.status === "DELAYED") && (
                          <div className="inline-flex gap-1.5">
                            {s.status === "OPEN" && (
                              <button
                                type="button"
                                onClick={() => void handleMarkDelayed(s)}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                              >
                                <Clock className="h-3 w-3" />
                                Delay
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setCancelTarget(s)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                            >
                              <AlertTriangle className="h-3 w-3" />
                              Cancel
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "audit" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={auditEntityFilter}
                onChange={(e) => {
                  setAuditPage(1);
                  setAuditEntityFilter(e.target.value);
                }}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="">All Entities</option>
                {["SYSTEM", "PATIENT", "DOCTOR_SESSION", "APPOINTMENT", "LAB_ORDER", "INVOICE"].map(
                  (et) => (
                    <option key={et} value={et}>
                      {et}
                    </option>
                  )
                )}
              </select>

              <select
                value={auditRoleFilter}
                onChange={(e) => {
                  setAuditPage(1);
                  setAuditRoleFilter(e.target.value);
                }}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="">All Roles</option>
                {["ADMIN", "DOCTOR", "RECEPTIONIST", "LAB_TECH", "PATHOLOGIST", "PATIENT"].map(
                  (r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  )
                )}
              </select>

              <input
                type="text"
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                placeholder="Filter action..."
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs w-48"
              />
              <button
                type="button"
                onClick={() => {
                  setAuditPage(1);
                  void loadAudit();
                }}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Apply
              </button>
            </div>

            <div className="space-y-2">
              {auditLogs.map((log) => {
                const isOpen = expandedAuditId === log.id;
                return (
                  <div
                    key={log.id}
                    className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedAuditId(isOpen ? null : log.id)}
                      className="w-full text-left px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded-full bg-teal-50 border border-teal-200 px-2 py-0.5 font-bold text-teal-800">
                          {log.actorRole}
                        </span>
                        <span className="font-mono font-semibold text-slate-900">{log.action}</span>
                        <span className="text-slate-500">
                          {log.entityType} · <code className="font-mono">{log.entityId.slice(0, 8)}</code>
                        </span>
                        <span className="text-slate-600">by {log.actor.fullName}</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span>{formatDateTime(log.createdAt)}</span>
                        {isOpen ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="border-t border-slate-100 bg-slate-50 p-4 space-y-3 text-xs">
                        {log.reason && (
                          <p className="text-slate-700">
                            <strong>Reason:</strong> {log.reason}
                          </p>
                        )}
                        <div className="grid gap-3 md:grid-cols-2">
                          <div>
                            <p className="font-semibold text-slate-600 mb-1">Before JSON</p>
                            <pre className="rounded-xl border border-slate-200 bg-white p-3 font-mono text-[11px] overflow-x-auto">
                              {log.beforeJson ? JSON.stringify(log.beforeJson, null, 2) : "null"}
                            </pre>
                          </div>
                          <div>
                            <p className="font-semibold text-slate-600 mb-1">After JSON</p>
                            <pre className="rounded-xl border border-slate-200 bg-white p-3 font-mono text-[11px] overflow-x-auto">
                              {log.afterJson ? JSON.stringify(log.afterJson, null, 2) : "null"}
                            </pre>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {auditPagination && auditPagination.totalPages > 1 && (
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>
                  Page {auditPagination.page} of {auditPagination.totalPages} ({auditPagination.total}{" "}
                  entries)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={auditPage <= 1}
                    onClick={() => setAuditPage((p) => p - 1)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={auditPage >= auditPagination.totalPages}
                    onClick={() => setAuditPage((p) => p + 1)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create Session Modal */}
      <Modal
        open={createSessionOpen}
        onClose={() => setCreateSessionOpen(false)}
        title="Create Doctor Session"
      >
        <form onSubmit={handleCreateSession} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Doctor</label>
            <select
              required
              value={sessionForm.doctorId}
              onChange={(e) => setSessionForm({ ...sessionForm, doctorId: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.user.fullName} ({d.specialty})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Branch</label>
            <select
              required
              value={sessionForm.branchId}
              onChange={(e) => setSessionForm({ ...sessionForm, branchId: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
              <input
                type="date"
                required
                value={sessionForm.sessionDate}
                onChange={(e) => setSessionForm({ ...sessionForm, sessionDate: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Max Patients</label>
              <input
                type="number"
                min={1}
                required
                value={sessionForm.maxPatients}
                onChange={(e) =>
                  setSessionForm({ ...sessionForm, maxPatients: Number(e.target.value) })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Start Time</label>
              <input
                type="time"
                required
                value={sessionForm.startTime}
                onChange={(e) => setSessionForm({ ...sessionForm, startTime: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">End Time</label>
              <input
                type="time"
                required
                value={sessionForm.endTime}
                onChange={(e) => setSessionForm({ ...sessionForm, endTime: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateSessionOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Create Session
            </button>
          </div>
        </form>
      </Modal>

      {/* Emergency Cancel Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Emergency Cancel Session"
        subtitle="Atomic cancellation with priority reschedule flagging and patient notifications."
      >
        <form onSubmit={handleEmergencyCancel} className="space-y-4">
          <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-900">
            Cancelling <strong>{cancelTarget?.doctor.user.fullName}</strong>&apos;s session on{" "}
            <strong>{formatDate(cancelTarget?.sessionDate)}</strong> will affect{" "}
            <strong className="font-mono">{cancelTarget?.bookedCount ?? 0}</strong> booked appointment(s).
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Reason (min 5 chars)</label>
            <textarea
              required
              minLength={5}
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Emergency reassignment"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCancelTarget(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Keep Session
            </button>
            <button
              type="submit"
              className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
            >
              Confirm Cancel
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
