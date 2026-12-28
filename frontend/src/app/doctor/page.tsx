"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Clock, Radio, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { ConflictBanner } from "@/components/ConflictBanner";
import { Modal } from "@/components/Modal";
import { StatusBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/Toast";
import { apiFetch, ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { Appointment, AppointmentStatus, DoctorSession } from "@/lib/types";

export default function DoctorConsolePage() {
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();

  const [sessions, setSessions] = useState<DoctorSession[]>([]);
  const [selectedSession, setSelectedSession] = useState<DoctorSession | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(false);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);

  const [delayTarget, setDelayTarget] = useState<DoctorSession | null>(null);
  const [delayReason, setDelayReason] = useState("");
  const [cancelTarget, setCancelTarget] = useState<DoctorSession | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const loadSessions = useCallback(async () => {
    if (!user?.doctorId) return;
    setLoading(true);
    try {
      const { data } = await apiFetch<{ sessions: DoctorSession[] }>(
        `/api/sessions?doctorId=${user.doctorId}`
      );
      setSessions(data.sessions);
      setSelectedSession((prev) => {
        if (!prev) return data.sessions[0] ?? null;
        return data.sessions.find((s) => s.id === prev.id) ?? data.sessions[0] ?? null;
      });
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to load sessions.", "error");
    } finally {
      setLoading(false);
    }
  }, [user?.doctorId, showToast]);

  const loadQueue = useCallback(async (sessionId: string) => {
    const { data } = await apiFetch<{ appointments: Appointment[] }>(
      `/api/appointments?sessionId=${sessionId}&limit=50`
    );
    setAppointments(data.appointments);
  }, []);

  useEffect(() => {
    if (!authLoading && user?.role === "DOCTOR") {
      void loadSessions();
    }
  }, [authLoading, user, loadSessions]);

  useEffect(() => {
    if (!authLoading && user?.role === "DOCTOR" && selectedSession) {
      void loadQueue(selectedSession.id);
    }
  }, [authLoading, user, selectedSession, loadQueue]);

  const handleAdvanceAppt = async (appt: Appointment, nextStatus: AppointmentStatus) => {
    setConflictMsg(null);
    try {
      await apiFetch(`/api/appointments/${appt.id}/status`, {
        method: "PATCH",
        body: { status: nextStatus, version: appt.version },
      });
      showToast(`Token #${appt.tokenNumber} -> ${nextStatus.replaceAll("_", " ")}`, "success");
      if (selectedSession) await loadQueue(selectedSession.id);
      await loadSessions();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictMsg(err.message);
      } else {
        showToast(err instanceof ApiError ? err.message : "Update failed.", "error");
      }
    }
  };

  const handleMarkDelayed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delayTarget) return;
    setConflictMsg(null);
    try {
      await apiFetch(`/api/sessions/${delayTarget.id}/status`, {
        method: "PATCH",
        body: {
          version: delayTarget.version,
          status: "DELAYED",
          reason: delayReason || "Doctor session running behind schedule.",
        },
      });
      showToast("Session marked DELAYED and patients notified.", "success");
      setDelayTarget(null);
      setDelayReason("");
      await loadSessions();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictMsg(err.message);
        setDelayTarget(null);
      } else {
        showToast(err instanceof ApiError ? err.message : "Failed to mark delayed.", "error");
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
      showToast(
        `Session cancelled atomically. ${data.affectedCount} appointment(s) flagged for priority rescheduling.`,
        "success"
      );
      setCancelTarget(null);
      setCancelReason("");
      await loadSessions();
      await loadQueue(cancelTarget.id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictMsg(err.message);
        setCancelTarget(null);
      } else {
        showToast(err instanceof ApiError ? err.message : "Cancel failed.", "error");
      }
    }
  };

  const activeBlastCount = appointments.filter(
    (a) => !["CANCELLED", "COMPLETED", "NO_SHOW"].includes(a.status)
  ).length;

  if (authLoading) {
    return (
      <AppShell>
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading doctor console...
        </div>
      </AppShell>
    );
  }

  if (!user || user.role !== "DOCTOR") {
    return (
      <AppShell>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
          <p className="text-base font-semibold text-amber-900">Doctor Access Required</p>
          <p className="text-sm text-amber-800 mt-1">
            Sign in with a DOCTOR account (e.g. <code>doctor1@medflow.local</code>).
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
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Doctor Console</h1>
            <p className="text-sm text-slate-600">
              {user.fullName} · Manage consultations, signal delays, or execute atomic emergency cancellations.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadSessions()}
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
              void loadSessions();
              if (selectedSession) void loadQueue(selectedSession.id);
            }}
            onDismiss={() => setConflictMsg(null)}
          />
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
              My Sessions ({sessions.length})
            </h2>
            {sessions.map((s) => (
              <div
                key={s.id}
                onClick={() => setSelectedSession(s)}
                className={`cursor-pointer rounded-2xl border p-4 shadow-sm transition-colors ${
                  selectedSession?.id === s.id
                    ? "border-teal-500 bg-teal-50/40"
                    : "border-slate-200 bg-white hover:border-teal-300"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {s.branch.code} · {formatDate(s.sessionDate)}
                    </p>
                    <p className="text-xs text-slate-600">
                      {s.startTime} – {s.endTime} · v{s.version}
                    </p>
                  </div>
                  <StatusBadge status={s.status} />
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Booked: <strong className="tabular-nums">{s.bookedCount}/{s.maxPatients}</strong>
                  </span>
                  <span>
                    Current: <strong className="font-mono">#{s.currentToken || "—"}</strong>
                  </span>
                </div>
                {s.cancelReason && (
                  <p className="mt-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                    Cancelled: {s.cancelReason}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                  <Link
                    href={`/queue?session=${s.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                  >
                    <Radio className="h-3.5 w-3.5" />
                    Queue
                  </Link>
                  {(s.status === "OPEN" || s.status === "DELAYED") && (
                    <>
                      {s.status === "OPEN" && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDelayTarget(s);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                        >
                          <Clock className="h-3.5 w-3.5" />
                          Mark Delayed
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSession(s);
                          setCancelTarget(s);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Emergency Cancel
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-7">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 mb-3">
              Consultation Queue
            </h2>
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Token</th>
                    <th className="px-4 py-3">Patient</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {appointments.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                        Select a session to inspect its consultation queue.
                      </td>
                    </tr>
                  ) : (
                    appointments.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-3 font-mono font-bold tabular-nums">#{a.tokenNumber}</td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">{a.patient?.fullName}</p>
                          <p className="text-xs font-mono text-slate-500">{a.patient?.mrn}</p>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={a.status} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          {a.status === "CHECKED_IN" && (
                            <button
                              type="button"
                              onClick={() => void handleAdvanceAppt(a, "IN_CONSULTATION")}
                              className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                            >
                              Start Consultation
                            </button>
                          )}
                          {a.status === "IN_CONSULTATION" && (
                            <button
                              type="button"
                              onClick={() => void handleAdvanceAppt(a, "COMPLETED")}
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              Complete
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={Boolean(delayTarget)}
        onClose={() => setDelayTarget(null)}
        title="Mark Session Delayed"
        subtitle="Active patients will receive simulated IN_APP + SMS alerts and the SSE board updates instantly."
      >
        <form onSubmit={handleMarkDelayed} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Delay Notice (optional)</label>
            <input
              value={delayReason}
              onChange={(e) => setDelayReason(e.target.value)}
              placeholder="Running 20 minutes behind schedule"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDelayTarget(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Confirm Delay
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Atomic Emergency Session Cancellation"
        subtitle="Review the blast radius before executing."
      >
        <form onSubmit={handleEmergencyCancel} className="space-y-4">
          <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900 space-y-1">
            <p className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              Blast Radius Preview
            </p>
            <p className="text-xs">
              This atomic transaction will cancel{" "}
              <strong className="font-mono text-sm">
                {cancelTarget?.id === selectedSession?.id ? activeBlastCount : cancelTarget?.bookedCount ?? 0}
              </strong>{" "}
              active appointment(s), flag each patient for{" "}
              <strong>priority rescheduling</strong>, queue simulated IN_APP + SMS alerts, write an
              audit log entry, and push a live <code>SESSION_CANCELLED</code> SSE broadcast.
            </p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Cancellation Reason (min 5 chars)
            </label>
            <textarea
              required
              minLength={5}
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Emergency ward duty"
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
              Cancel Session Atomically
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
