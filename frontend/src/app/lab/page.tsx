"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { ConflictBanner } from "@/components/ConflictBanner";
import { Modal } from "@/components/Modal";
import { StatusBadge } from "@/components/StatusBadge";
import { useToast } from "@/components/Toast";
import { apiFetch, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { LabOrder, LabOrderStatus } from "@/lib/types";

interface KvRow {
  key: string;
  value: string;
}

const PRESET_RESULTS: Record<string, KvRow[]> = {
  CBC: [
    { key: "Hemoglobin", value: "14.1 g/dL (Ref: 13.0–17.0)" },
    { key: "WBC", value: "6,900 /uL (Ref: 4,000–11,000)" },
    { key: "Platelets", value: "255,000 /uL (Ref: 150,000–450,000)" },
    { key: "Impression", value: "Within normal reference limits." },
  ],
  LIPID: [
    { key: "TotalCholesterol", value: "190 mg/dL (Ref: <200)" },
    { key: "HDL", value: "52 mg/dL (Ref: >40)" },
    { key: "LDL", value: "112 mg/dL (Ref: <130)" },
    { key: "Triglycerides", value: "130 mg/dL (Ref: <150)" },
  ],
  HBA1C: [
    { key: "HbA1c", value: "5.4% (Ref: <5.7%)" },
    { key: "Impression", value: "Normal glycemic control." },
  ],
};

export default function LabWorkbenchPage() {
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();

  const [orders, setOrders] = useState<LabOrder[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);

  // Lab Tech result submission modal
  const [submitTarget, setSubmitTarget] = useState<LabOrder | null>(null);
  const [kvRows, setKvRows] = useState<KvRow[]>([{ key: "", value: "" }]);

  // Pathologist review modal
  const [reviewTarget, setReviewTarget] = useState<LabOrder | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const isAllowed =
    user?.role === "LAB_TECH" || user?.role === "PATHOLOGIST" || user?.role === "ADMIN";

  const loadOrders = useCallback(async () => {
    if (!isAllowed) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (statusFilter) params.set("status", statusFilter);
      if (searchQuery.trim()) params.set("q", searchQuery.trim());
      const { data } = await apiFetch<{ labOrders: LabOrder[] }>(`/api/lab-orders?${params}`);
      setOrders(data.labOrders);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to load lab orders.", "error");
    } finally {
      setLoading(false);
    }
  }, [isAllowed, statusFilter, searchQuery, showToast]);

  useEffect(() => {
    if (!authLoading && isAllowed) {
      void loadOrders();
    }
  }, [authLoading, isAllowed, loadOrders]);

  const handleTransition = async (
    order: LabOrder,
    targetStatus: LabOrderStatus,
    extra: { resultPayload?: Record<string, unknown>; rejectionReason?: string } = {}
  ) => {
    setConflictMsg(null);
    try {
      await apiFetch(`/api/lab-orders/${order.id}/transition`, {
        method: "PATCH",
        body: {
          targetStatus,
          version: order.version,
          ...extra,
        },
      });
      showToast(`${order.sampleBarcode} -> ${targetStatus.replaceAll("_", " ")}`, "success");
      setSubmitTarget(null);
      setReviewTarget(null);
      setRejectReason("");
      await loadOrders();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictMsg(err.message);
        setSubmitTarget(null);
        setReviewTarget(null);
      } else {
        showToast(err instanceof ApiError ? err.message : "Transition failed.", "error");
      }
    }
  };

  const openSubmitModal = (order: LabOrder) => {
    setSubmitTarget(order);
    if (order.resultPayload && Object.keys(order.resultPayload).length > 0) {
      setKvRows(
        Object.entries(order.resultPayload).map(([k, v]) => ({ key: k, value: String(v) }))
      );
    } else {
      setKvRows(PRESET_RESULTS[order.test.code] ?? [{ key: "Result", value: "" }]);
    }
  };

  const handleSubmitResults = (e: React.FormEvent) => {
    e.preventDefault();
    if (!submitTarget) return;
    const payload: Record<string, string> = {};
    for (const row of kvRows) {
      const k = row.key.trim();
      const v = row.value.trim();
      if (k && v) payload[k] = v;
    }
    if (Object.keys(payload).length === 0) {
      showToast("Add at least one parameter and value.", "error");
      return;
    }
    void handleTransition(submitTarget, "PENDING_REVIEW", { resultPayload: payload });
  };

  if (authLoading) {
    return (
      <AppShell>
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading lab workbench...
        </div>
      </AppShell>
    );
  }

  if (!user || !isAllowed) {
    return (
      <AppShell>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
          <p className="text-base font-semibold text-amber-900">Lab Workbench Access Required</p>
          <p className="text-sm text-amber-800 mt-1">
            Sign in as <code>labtech@medflow.local</code>, <code>pathologist@medflow.local</code>, or{" "}
            <code>admin@medflow.local</code>.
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
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <FlaskConical className="h-6 w-6 text-teal-700" />
              Diagnostic Lab Workbench
            </h1>
            <p className="text-sm text-slate-600">
              {user.role === "LAB_TECH"
                ? "Lab Tech mode: collect samples, run assays, submit results for Pathologist sign-off."
                : user.role === "PATHOLOGIST"
                  ? "Pathologist mode: clinically review, approve/publish, or reject submitted reports."
                  : "Admin read-only view: strict clinical separation prevents Admin from approving reports."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadOrders()}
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
              void loadOrders();
            }}
            onDismiss={() => setConflictMsg(null)}
          />
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              "",
              "ORDERED",
              "SAMPLE_COLLECTED",
              "IN_PROCESSING",
              "PENDING_REVIEW",
              "REJECTED",
              "APPROVED_PUBLISHED",
            ].map((st) => (
              <button
                key={st || "ALL"}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-full px-3 py-1 text-xs font-semibold border transition-colors ${
                  statusFilter === st
                    ? "bg-teal-700 text-white border-teal-700"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {st ? st.replaceAll("_", " ") : "ALL"}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadOrders();
            }}
            className="flex items-center gap-2"
          >
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Barcode, MRN, name..."
                className="rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-sm w-56"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Filter
            </button>
          </form>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {orders.length === 0 ? (
            <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              No lab orders match your current filter.
            </div>
          ) : (
            orders.map((order) => (
              <div
                key={order.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-bold text-slate-900">
                          {order.sampleBarcode}
                        </span>
                        <span className="rounded-md bg-slate-100 border border-slate-200 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                          v{order.version}
                        </span>
                      </div>
                      <p className="text-base font-semibold text-slate-900 mt-1">
                        {order.test.name}{" "}
                        <span className="text-xs font-normal text-slate-500">
                          ({order.test.department})
                        </span>
                      </p>
                      <p className="text-xs text-slate-600">
                        {order.patient?.fullName} ·{" "}
                        <span className="font-mono">{order.patient?.mrn}</span> · {order.branch.code}
                      </p>
                    </div>
                    <StatusBadge status={order.status} />
                  </div>

                  {order.status === "REJECTED" && order.rejectionReason && (
                    <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                      <div>
                        <p className="font-semibold">Rejected by Pathologist</p>
                        <p>{order.rejectionReason}</p>
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 text-[11px] text-slate-600 space-y-1">
                    <p>
                      Collected by:{" "}
                      <span className="font-semibold text-slate-800">
                        {order.collectedBy?.fullName || "—"}
                      </span>
                    </p>
                    <p>
                      Processed by:{" "}
                      <span className="font-semibold text-slate-800">
                        {order.processedBy?.fullName || "—"}
                      </span>
                    </p>
                    <p>
                      Approved by:{" "}
                      <span className="font-semibold text-slate-800">
                        {order.approvedBy?.fullName || "—"}
                        {order.publishedAt ? ` (${formatDateTime(order.publishedAt)})` : ""}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  {user.role === "LAB_TECH" && order.status === "ORDERED" && (
                    <button
                      type="button"
                      onClick={() => void handleTransition(order, "SAMPLE_COLLECTED")}
                      className="rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700"
                    >
                      Collect Sample
                    </button>
                  )}

                  {user.role === "LAB_TECH" &&
                    (order.status === "SAMPLE_COLLECTED" || order.status === "REJECTED") && (
                      <button
                        type="button"
                        onClick={() => void handleTransition(order, "IN_PROCESSING")}
                        className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        {order.status === "REJECTED" ? "Rework / Start Processing" : "Start Processing"}
                      </button>
                    )}

                  {user.role === "LAB_TECH" && order.status === "IN_PROCESSING" && (
                    <button
                      type="button"
                      onClick={() => openSubmitModal(order)}
                      className="rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      Submit Results for Review
                    </button>
                  )}

                  {user.role === "LAB_TECH" && order.status === "PENDING_REVIEW" && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                      <Lock className="h-3.5 w-3.5" />
                      Pathologist approval required
                    </span>
                  )}

                  {user.role === "PATHOLOGIST" && order.status === "PENDING_REVIEW" && (
                    <button
                      type="button"
                      onClick={() => {
                        setReviewTarget(order);
                        setRejectReason("");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Review &amp; Decide
                    </button>
                  )}

                  {user.role === "ADMIN" && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                      <Lock className="h-3.5 w-3.5" />
                      Read-only (clinical separation of duties)
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Lab Tech Result Entry Modal */}
      <Modal
        open={Boolean(submitTarget)}
        onClose={() => setSubmitTarget(null)}
        title="Submit Results for Pathologist Review"
        subtitle={
          submitTarget
            ? `${submitTarget.sampleBarcode} · ${submitTarget.test.name} (v${submitTarget.version})`
            : undefined
        }
      >
        {submitTarget && (
          <form onSubmit={handleSubmitResults} className="space-y-4">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() =>
                  setKvRows(
                    PRESET_RESULTS[submitTarget.test.code] ?? [
                      { key: "Result", value: "Normal" },
                      { key: "Impression", value: "Within normal limits." },
                    ]
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Quick-Fill {submitTarget.test.code} Preset
              </button>
            </div>

            <div className="space-y-2">
              {kvRows.map((row, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    placeholder="Parameter"
                    value={row.key}
                    onChange={(e) => {
                      const next = [...kvRows];
                      next[idx] = { ...next[idx], key: e.target.value };
                      setKvRows(next);
                    }}
                    className="w-1/3 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="Measured value / ref range"
                    value={row.value}
                    onChange={(e) => {
                      const next = [...kvRows];
                      next[idx] = { ...next[idx], value: e.target.value };
                      setKvRows(next);
                    }}
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setKvRows(kvRows.filter((_, i) => i !== idx))}
                    disabled={kvRows.length === 1}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setKvRows([...kvRows, { key: "", value: "" }])}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Parameter
              </button>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSubmitTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                Submit for Review
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Pathologist Review Modal */}
      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title="Pathologist Clinical Review"
        subtitle={
          reviewTarget
            ? `${reviewTarget.sampleBarcode} · ${reviewTarget.test.name} (v${reviewTarget.version})`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {reviewTarget && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Parameter</th>
                    <th className="px-4 py-2.5">Submitted Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {Object.entries(reviewTarget.resultPayload ?? {}).map(([k, v]) => (
                    <tr key={k}>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{k}</td>
                      <td className="px-4 py-2.5 text-slate-700">{String(v)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-red-200 bg-red-50/60 p-3.5 space-y-2">
              <label className="block text-xs font-semibold text-red-900">
                Rejection Reason (required only if rejecting, min 5 chars)
              </label>
              <textarea
                rows={2}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Hemolyzed sample; please re-run assay."
                className="w-full rounded-xl border border-red-200 bg-white px-3 py-2 text-xs"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  if (rejectReason.trim().length < 5) {
                    showToast("Provide a rejection reason (min 5 chars).", "error");
                    return;
                  }
                  void handleTransition(reviewTarget, "REJECTED", {
                    rejectionReason: rejectReason.trim(),
                  });
                }}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                Reject with Reason
              </button>
              <button
                type="button"
                onClick={() => void handleTransition(reviewTarget, "APPROVED_PUBLISHED")}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Approve &amp; Publish Report
              </button>
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
