"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Clock, RefreshCw, ShieldCheck, Users, Wifi, WifiOff } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { API_BASE_URL } from "@/lib/config";
import { apiFetch } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import type { Branch, DoctorSession, QueueSnapshot } from "@/lib/types";

function LiveQueueContent() {
  const searchParams = useSearchParams();
  const initialSessionParam = searchParams.get("session") || "";

  const [branches, setBranches] = useState<Branch[]>([]);
  const [sessions, setSessions] = useState<DoctorSession[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState(initialSessionParam);

  const [snapshot, setSnapshot] = useState<QueueSnapshot | null>(null);
  const [sseState, setSseState] = useState<"connecting" | "live" | "reconnecting">("connecting");
  const [lastEvent, setLastEvent] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ branches: Branch[] }>("/api/branches", { token: null }),
      apiFetch<{ sessions: DoctorSession[] }>("/api/sessions", { token: null }),
    ])
      .then(([bRes, sRes]) => {
        if (!active) return;
        setBranches(bRes.data.branches);
        setSessions(sRes.data.sessions);
        if (!initialSessionParam && sRes.data.sessions.length > 0) {
          setSelectedSessionId(sRes.data.sessions[0].id);
        }
      })
      .catch(() => {
        if (active) setErrorMsg("Unable to load sessions from the API.");
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });
    return () => {
      active = false;
    };
  }, [initialSessionParam]);

  const filteredSessions = selectedBranchId
    ? sessions.filter((s) => s.branchId === selectedBranchId)
    : sessions;

  const fetchSnapshot = useCallback(async (sessionId: string) => {
    if (!sessionId) return;
    try {
      const { data } = await apiFetch<QueueSnapshot>(`/api/queue/snapshot/${sessionId}`, {
        token: null,
      });
      setSnapshot(data);
      setErrorMsg(null);
    } catch {
      setErrorMsg("Could not fetch queue snapshot.");
    }
  }, []);

  useEffect(() => {
    if (!selectedSessionId) return;
    const url = `${API_BASE_URL}/api/queue/stream/${selectedSessionId}`;
    const es = new EventSource(url);

    const handleEvent = (eventName: string) => (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as QueueSnapshot;
        setSnapshot(parsed);
        setSseState("live");
        setLastEvent(eventName);
        setErrorMsg(null);
      } catch {
        // ignore malformed frames
      }
    };

    es.onopen = () => {
      setSseState("live");
    };
    es.onerror = () => {
      setSseState("reconnecting");
    };

    const events = [
      "snapshot",
      "APPOINTMENT_BOOKED",
      "QUEUE_UPDATED",
      "SESSION_UPDATED",
      "SESSION_CANCELLED",
    ];
    for (const evt of events) {
      es.addEventListener(evt, handleEvent(evt) as EventListener);
    }

    return () => {
      es.close();
    };
  }, [selectedSessionId]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Live Waiting Room Queue
            </h1>
            {selectedSessionId && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                  sseState === "live"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : sseState === "reconnecting"
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-slate-200 bg-slate-100 text-slate-600"
                }`}
              >
                {sseState === "live" ? (
                  <>
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    <Wifi className="h-3 w-3" />
                    LIVE
                  </>
                ) : sseState === "reconnecting" ? (
                  <>
                    <WifiOff className="h-3 w-3" />
                    RECONNECTING...
                  </>
                ) : (
                  "CONNECTING..."
                )}
              </span>
            )}
          </div>
          <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-slate-600">
            <ShieldCheck className="h-3.5 w-3.5 text-teal-600" />
            Zero-PII Public Display — patient names and medical records are never broadcast on this screen.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedBranchId}
            onChange={(e) => {
              const nextBranch = e.target.value;
              setSelectedBranchId(nextBranch);
              const list = nextBranch ? sessions.filter((s) => s.branchId === nextBranch) : sessions;
              if (list.length > 0 && !list.some((s) => s.id === selectedSessionId)) {
                setSelectedSessionId(list[0].id);
              }
            }}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
          >
            <option value="">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {b.name}
              </option>
            ))}
          </select>

          <select
            value={selectedSessionId}
            onChange={(e) => {
              setSseState("connecting");
              setSelectedSessionId(e.target.value);
            }}
            disabled={loadingList || filteredSessions.length === 0}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-w-[260px] focus:border-teal-600 focus:outline-none"
          >
            {filteredSessions.length === 0 ? (
              <option value="">No sessions available</option>
            ) : (
              filteredSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.branch.code} · {s.doctor.user.fullName} ({s.sessionDate} {s.startTime})
                </option>
              ))
            )}
          </select>

          <button
            type="button"
            onClick={() => void fetchSnapshot(selectedSessionId)}
            disabled={!selectedSessionId}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {errorMsg}
        </div>
      )}

      {snapshot ? (
        <>
          {snapshot.status === "CANCELLED" && (
            <div className="flex items-start gap-3 rounded-2xl border border-red-300 bg-red-50 px-5 py-4 text-red-900 shadow-sm">
              <AlertTriangle className="h-6 w-6 shrink-0 text-red-600 mt-0.5" />
              <div>
                <p className="text-base font-bold">Session Cancelled</p>
                <p className="text-sm mt-0.5">
                  Reason: {snapshot.cancelReason || "Emergency schedule update."} Affected patients
                  have been flagged for priority rescheduling.
                </p>
              </div>
            </div>
          )}

          {snapshot.status === "DELAYED" && (
            <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-amber-900 shadow-sm">
              <Clock className="h-6 w-6 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <p className="text-base font-bold">Session Delayed</p>
                <p className="text-sm mt-0.5">
                  This consultation session is currently running behind schedule. Wait times update automatically.
                </p>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-xl font-bold text-slate-900">{snapshot.doctorName}</h2>
                <StatusBadge status={snapshot.status} />
              </div>
              <p className="text-sm text-slate-600 mt-0.5">
                {snapshot.specialty} · {snapshot.branchName}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {formatDate(snapshot.sessionDate)} · {snapshot.startTime} – {snapshot.endTime} · Avg{" "}
                {snapshot.avgConsultMins} min/patient
              </p>
            </div>
            <div className="text-right text-xs text-slate-500">
              <p>Last update: {formatDateTime(snapshot.updatedAt)}</p>
              {lastEvent && (
                <p className="mt-1 font-mono text-[11px] text-teal-700">event: {lastEvent}</p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="sm:col-span-2 lg:col-span-2 rounded-3xl border border-teal-200 bg-teal-700 p-6 text-white shadow-md">
              <p className="text-xs font-semibold uppercase tracking-widest text-teal-100">
                Now Serving
              </p>
              <p className="mt-3 text-6xl font-extrabold tabular-nums tracking-tight">
                {snapshot.currentToken > 0 ? `#${snapshot.currentToken}` : "—"}
              </p>
              <p className="mt-3 text-sm text-teal-100">
                {snapshot.status === "OPEN"
                  ? "Proceed to consultation room when your token appears."
                  : snapshot.status === "CANCELLED"
                    ? "Session cancelled — please check notifications."
                    : `Session status: ${snapshot.status}`}
              </p>
            </div>

            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Next Token
              </p>
              <p className="mt-3 text-4xl font-bold text-slate-900 tabular-nums">
                {snapshot.nextToken !== null ? `#${snapshot.nextToken}` : "—"}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                {snapshot.checkedInCount} checked in
              </p>
            </div>

            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Waiting Ahead
              </p>
              <p className="mt-3 text-4xl font-bold text-slate-900 tabular-nums flex items-center gap-2">
                <Users className="h-7 w-7 text-teal-600" />
                {snapshot.waitingCount}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                Est. wait: <span className="font-semibold text-slate-800">{snapshot.estWaitMins} min</span>
              </p>
            </div>

            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Slots Filled
              </p>
              <p className="mt-3 text-4xl font-bold text-slate-900 tabular-nums">
                {snapshot.activeTokensCount}
                <span className="text-xl font-medium text-slate-400">/{snapshot.maxPatients}</span>
              </p>
              <div className="mt-3 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-teal-600 transition-all duration-300"
                  style={{
                    width: `${Math.min(
                      100,
                      snapshot.maxPatients > 0
                        ? (snapshot.activeTokensCount / snapshot.maxPatients) * 100
                        : 0
                    )}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
          {loadingList ? "Loading live queue sessions..." : "Select a doctor session above to watch the live queue."}
        </div>
      )}
    </div>
  );
}

export default function LiveQueuePage() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
            Loading live queue board...
          </div>
        }
      >
        <LiveQueueContent />
      </Suspense>
    </AppShell>
  );
}
