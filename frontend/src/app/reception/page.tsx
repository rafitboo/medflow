"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CreditCard,
  FlaskConical,
  Plus,
  Printer,
  Radio,
  Receipt,
  RefreshCw,
  Search,
  UserPlus,
  Users,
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
  AppointmentStatus,
  Branch,
  DiagnosticTest,
  DoctorSession,
  Invoice,
  Patient,
  PatientHistory,
  PaymentMethod,
} from "@/lib/types";

export default function ReceptionPage() {
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<"queue" | "patients" | "billing">("queue");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [tests, setTests] = useState<DiagnosticTest[]>([]);
  const [sessions, setSessions] = useState<DoctorSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [appointments, setAppointments] = useState<Appointment[]>([]);

  const [patientQuery, setPatientQuery] = useState("");
  const [patients, setPatients] = useState<Patient[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState("");

  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Modals
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInPatientId, setWalkInPatientId] = useState("");
  const [newPatientOpen, setNewPatientOpen] = useState(false);
  const [newPatientForm, setNewPatientForm] = useState({
    fullName: "",
    phone: "",
    dob: "",
    gender: "",
    registeredBranchId: "",
  });
  const [newPatientError, setNewPatientError] = useState<string | null>(null);

  const [historyModal, setHistoryModal] = useState<PatientHistory | null>(null);
  const [labOrderPatient, setLabOrderPatient] = useState<Patient | null>(null);
  const [labTestId, setLabTestId] = useState("");

  const [payInvoice, setPayInvoice] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("CASH");
  const [payNote, setPayNote] = useState("");
  const [payKey, setPayKey] = useState("");
  const [payReplayBadge, setPayReplayBadge] = useState(false);

  const [discountInvoice, setDiscountInvoice] = useState<Invoice | null>(null);
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountReason, setDiscountReason] = useState("");

  const [refundInvoice, setRefundInvoice] = useState<Invoice | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>("CASH");
  const [refundReason, setRefundReason] = useState("");
  const [refundKey, setRefundKey] = useState("");

  const [receiptInvoice, setReceiptInvoice] = useState<Invoice | null>(null);

  const isAllowed = user?.role === "RECEPTIONIST" || user?.role === "ADMIN";

  const loadBase = useCallback(async () => {
    const params = new URLSearchParams();
    if (user?.role === "RECEPTIONIST" && user.branchId) {
      params.set("branchId", user.branchId);
    }
    const [bRes, tRes, sRes] = await Promise.all([
      apiFetch<{ branches: Branch[] }>("/api/branches", { token: null }),
      apiFetch<{ tests: DiagnosticTest[] }>("/api/tests", { token: null }),
      apiFetch<{ sessions: DoctorSession[] }>(`/api/sessions${params.toString() ? `?${params}` : ""}`),
    ]);
    setBranches(bRes.data.branches);
    setTests(tRes.data.tests);
    setSessions(sRes.data.sessions);
    if (!labTestId && tRes.data.tests.length > 0) setLabTestId(tRes.data.tests[0].id);
    if (!selectedSessionId && sRes.data.sessions.length > 0) {
      setSelectedSessionId(sRes.data.sessions[0].id);
    }
    if (!newPatientForm.registeredBranchId) {
      setNewPatientForm((prev) => ({
        ...prev,
        registeredBranchId: user?.branchId || bRes.data.branches[0]?.id || "",
      }));
    }
  }, [user, labTestId, selectedSessionId, newPatientForm.registeredBranchId]);

  const loadAppointments = useCallback(async (sessionId: string) => {
    if (!sessionId) {
      setAppointments([]);
      return;
    }
    const { data } = await apiFetch<{ appointments: Appointment[] }>(
      `/api/appointments?sessionId=${sessionId}&limit=50`
    );
    setAppointments(data.appointments);
  }, []);

  const loadPatients = useCallback(async (q: string) => {
    const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}&limit=50` : "?limit=50";
    const { data } = await apiFetch<{ patients: Patient[] }>(`/api/patients${qs}`);
    setPatients(data.patients);
    if (data.patients.length > 0 && !walkInPatientId) {
      setWalkInPatientId(data.patients[0].id);
    }
  }, [walkInPatientId]);

  const loadInvoices = useCallback(async () => {
    const params = new URLSearchParams({ limit: "50" });
    if (invoiceStatusFilter) params.set("status", invoiceStatusFilter);
    const { data } = await apiFetch<{ invoices: Invoice[] }>(`/api/invoices?${params}`);
    setInvoices(data.invoices);
  }, [invoiceStatusFilter]);

  const refreshAll = useCallback(async () => {
    if (!isAllowed) return;
    setLoading(true);
    try {
      await Promise.all([loadBase(), loadPatients(patientQuery), loadInvoices()]);
      if (selectedSessionId) await loadAppointments(selectedSessionId);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to load reception data.", "error");
    } finally {
      setLoading(false);
    }
  }, [isAllowed, loadBase, loadPatients, loadInvoices, loadAppointments, patientQuery, selectedSessionId, showToast]);

  useEffect(() => {
    if (!authLoading && isAllowed) {
      void refreshAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id]);

  useEffect(() => {
    if (!authLoading && isAllowed && selectedSessionId) {
      void loadAppointments(selectedSessionId);
    }
  }, [authLoading, isAllowed, selectedSessionId, loadAppointments]);

  useEffect(() => {
    if (!authLoading && isAllowed) {
      void loadInvoices();
    }
  }, [authLoading, isAllowed, invoiceStatusFilter, loadInvoices]);

  const handleTransitionAppt = async (appt: Appointment, nextStatus: AppointmentStatus) => {
    setConflictMsg(null);
    try {
      await apiFetch(`/api/appointments/${appt.id}/status`, {
        method: "PATCH",
        body: { status: nextStatus, version: appt.version },
      });
      showToast(`Token #${appt.tokenNumber} -> ${nextStatus.replaceAll("_", " ")}`, "success");
      await loadAppointments(selectedSessionId);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictMsg(err.message);
      } else {
        showToast(err instanceof ApiError ? err.message : "Transition failed.", "error");
      }
    }
  };

  const handleWalkInBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !walkInPatientId) return;
    try {
      const { data } = await apiFetch<{ appointment: Appointment }>("/api/appointments", {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("walkin"),
        body: { sessionId: selectedSessionId, patientId: walkInPatientId },
      });
      showToast(`Walk-in booked: Token #${data.appointment.tokenNumber}`, "success");
      setWalkInOpen(false);
      await Promise.all([loadAppointments(selectedSessionId), loadInvoices(), loadBase()]);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Walk-in booking failed.", "error");
    }
  };

  const handleCreatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewPatientError(null);
    try {
      const { data } = await apiFetch<{ patient: Patient }>("/api/patients", {
        method: "POST",
        body: {
          fullName: newPatientForm.fullName,
          phone: newPatientForm.phone,
          dob: newPatientForm.dob || undefined,
          gender: newPatientForm.gender || undefined,
          registeredBranchId: newPatientForm.registeredBranchId || undefined,
        },
      });
      showToast(`Registered ${data.patient.fullName} (${data.patient.mrn})`, "success");
      setNewPatientOpen(false);
      setNewPatientForm({
        fullName: "",
        phone: "",
        dob: "",
        gender: "",
        registeredBranchId: user?.branchId || branches[0]?.id || "",
      });
      await loadPatients(patientQuery);
    } catch (err) {
      setNewPatientError(err instanceof ApiError ? err.message : "Registration failed.");
    }
  };

  const handleOpenHistory = async (mrn: string) => {
    try {
      const { data } = await apiFetch<PatientHistory>(`/api/patients/${mrn}/history`);
      setHistoryModal(data);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not load history.", "error");
    }
  };

  const handleOrderLab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!labOrderPatient || !labTestId) return;
    try {
      const { data } = await apiFetch<{ labOrder: { sampleBarcode: string } }>("/api/lab-orders", {
        method: "POST",
        body: {
          patientId: labOrderPatient.id,
          testId: labTestId,
          branchId: user?.branchId || labOrderPatient.registeredBranchId,
        },
      });
      showToast(`Lab order created: ${data.labOrder.sampleBarcode}`, "success");
      setLabOrderPatient(null);
      await loadInvoices();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to create lab order.", "error");
    }
  };

  const handleCollectPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInvoice) return;
    setPayReplayBadge(false);
    try {
      const { data, headers } = await apiFetch<{
        invoice: Invoice;
        idempotentReplay?: boolean;
      }>(`/api/invoices/${payInvoice.id}/payments`, {
        method: "POST",
        idempotencyKey: payKey,
        body: {
          amount: Number(payAmount),
          method: payMethod,
          note: payNote || undefined,
        },
      });
      const isReplay = headers.get("x-idempotent-replay") === "true" || Boolean(data.idempotentReplay);
      setPayReplayBadge(isReplay);
      showToast(
        isReplay
          ? "X-Idempotent-Replay: Payment already recorded (no duplicate charge)."
          : `Payment of ${formatBdt(payAmount)} recorded.`,
        isReplay ? "info" : "success"
      );
      if (!isReplay) setPayInvoice(null);
      await loadInvoices();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Payment failed.", "error");
    }
  };

  const handleApplyDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!discountInvoice) return;
    setConflictMsg(null);
    try {
      await apiFetch(`/api/invoices/${discountInvoice.id}/discount`, {
        method: "PATCH",
        body: {
          discount: Number(discountAmount),
          version: discountInvoice.version,
          reason: discountReason,
        },
      });
      showToast("Discount updated.", "success");
      setDiscountInvoice(null);
      await loadInvoices();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictMsg(err.message);
        setDiscountInvoice(null);
      } else {
        showToast(err instanceof ApiError ? err.message : "Discount failed.", "error");
      }
    }
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundInvoice) return;
    try {
      const { headers } = await apiFetch(`/api/invoices/${refundInvoice.id}/refunds`, {
        method: "POST",
        idempotencyKey: refundKey,
        body: {
          amount: Number(refundAmount),
          method: refundMethod,
          reason: refundReason,
        },
      });
      const isReplay = headers.get("x-idempotent-replay") === "true";
      showToast(
        isReplay ? "X-Idempotent-Replay: Refund already recorded." : `Refund of ${formatBdt(refundAmount)} recorded.`,
        isReplay ? "info" : "success"
      );
      setRefundInvoice(null);
      await loadInvoices();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Refund failed.", "error");
    }
  };

  if (authLoading) {
    return (
      <AppShell>
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading reception desk...
        </div>
      </AppShell>
    );
  }

  if (!user || !isAllowed) {
    return (
      <AppShell>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
          <p className="text-base font-semibold text-amber-900">Reception Access Required</p>
          <p className="text-sm text-amber-800 mt-1">
            Sign in as <code>reception@medflow.local</code> or <code>admin@medflow.local</code>.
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
            <h1 className="text-2xl font-bold text-slate-900">Receptionist Desk</h1>
            <p className="text-sm text-slate-600">
              Queue check-in, cross-branch MRN registry, diagnostic orders, and idempotent billing.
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
            { id: "queue" as const, label: "Queue & Check-In", icon: Radio },
            { id: "patients" as const, label: "Global Patient Registry", icon: Users },
            { id: "billing" as const, label: "Billing & Receipts", icon: Receipt },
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

        {tab === "queue" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <select
                value={selectedSessionId}
                onChange={(e) => setSelectedSessionId(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm min-w-[280px]"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.branch.code} · {s.doctor.user.fullName} ({s.sessionDate} {s.startTime}) [{s.status}]
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2">
                {selectedSessionId && (
                  <Link
                    href={`/queue?session=${selectedSessionId}`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                  >
                    <Radio className="h-3.5 w-3.5" />
                    Public Board
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setWalkInOpen(true)}
                  disabled={!selectedSessionId}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  Walk-In Booking
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Token</th>
                    <th className="px-4 py-3">Patient</th>
                    <th className="px-4 py-3">Slot</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Ver</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {appointments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No appointments in this session yet.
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
                        <td className="px-4 py-3 text-xs tabular-nums">{a.slotTime || "—"}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={a.status} />
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-500">v{a.version}</td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {a.status === "CONFIRMED" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleTransitionAppt(a, "CHECKED_IN")}
                                  className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                                >
                                  Check In
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleTransitionAppt(a, "NO_SHOW")}
                                  className="rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-100"
                                >
                                  No Show
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleTransitionAppt(a, "CANCELLED")}
                                  className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                            {a.status === "CHECKED_IN" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleTransitionAppt(a, "IN_CONSULTATION")}
                                  className="rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800"
                                >
                                  Call Next
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleTransitionAppt(a, "NO_SHOW")}
                                  className="rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-100"
                                >
                                  No Show
                                </button>
                              </>
                            )}
                            {a.status === "IN_CONSULTATION" && (
                              <button
                                type="button"
                                onClick={() => void handleTransitionAppt(a, "COMPLETED")}
                                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                Complete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "patients" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadPatients(patientQuery);
                }}
                className="flex items-center gap-2"
              >
                <div className="relative">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={patientQuery}
                    onChange={(e) => setPatientQuery(e.target.value)}
                    placeholder="Search MRN, phone, or name..."
                    className="rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm w-64"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Search
                </button>
              </form>

              <button
                type="button"
                onClick={() => {
                  setNewPatientError(null);
                  setNewPatientOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <UserPlus className="h-4 w-4" />
                Register New Patient
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">MRN</th>
                    <th className="px-4 py-3">Full Name</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">Home Branch</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {patients.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3 font-mono font-semibold text-teal-800">{p.mrn}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{p.fullName}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">{p.phoneNormalized}</td>
                      <td className="px-4 py-3 text-xs">{p.registeredBranch.code}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleOpenHistory(p.mrn)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            History
                          </button>
                          <button
                            type="button"
                            onClick={() => setLabOrderPatient(p)}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-50 border border-teal-200 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                          >
                            <FlaskConical className="h-3.5 w-3.5" />
                            Order Lab
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "billing" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {["", "UNPAID", "PARTIAL", "PAID", "REFUNDED"].map((st) => (
                <button
                  key={st || "ALL"}
                  type="button"
                  onClick={() => setInvoiceStatusFilter(st)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold border transition-colors ${
                    invoiceStatusFilter === st
                      ? "bg-teal-700 text-white border-teal-700"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {st || "ALL"}
                </button>
              ))}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Patient</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3 text-right">Due</th>
                    <th className="px-4 py-3 text-right">Paid</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{inv.patient?.fullName}</p>
                        <p className="text-xs font-mono text-slate-500">{inv.patient?.mrn}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">{inv.referenceType}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatBdt(inv.totalDue)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatBdt(inv.paidAmount)}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {formatBdt(inv.balanceDue)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={inv.status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {inv.balanceDue > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayInvoice(inv);
                                setPayAmount(String(inv.balanceDue));
                                setPayMethod("CASH");
                                setPayNote("");
                                setPayKey(generateIdempotencyKey("pay"));
                                setPayReplayBadge(false);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800"
                            >
                              <CreditCard className="h-3 w-3" />
                              Pay
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setDiscountInvoice(inv);
                              setDiscountAmount(String(inv.discount));
                              setDiscountReason("");
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Discount
                          </button>
                          {inv.paidAmount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setRefundInvoice(inv);
                                setRefundAmount(String(inv.paidAmount));
                                setRefundMethod("CASH");
                                setRefundReason("");
                                setRefundKey(generateIdempotencyKey("ref"));
                              }}
                              className="rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1 text-xs font-semibold text-purple-800 hover:bg-purple-100"
                            >
                              Refund
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setReceiptInvoice(inv)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Printer className="h-3 w-3" />
                            Receipt
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Walk-In Booking Modal */}
      <Modal
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        title="Walk-In Appointment Booking"
        subtitle="Uses FOR UPDATE lock and Idempotency-Key protection."
      >
        <form onSubmit={handleWalkInBook} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Select Global Patient</label>
            <select
              required
              value={walkInPatientId}
              onChange={(e) => setWalkInPatientId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.mrn} — {p.fullName} ({p.phoneNormalized})
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setWalkInOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Confirm Booking
            </button>
          </div>
        </form>
      </Modal>

      {/* Register Patient Modal */}
      <Modal
        open={newPatientOpen}
        onClose={() => setNewPatientOpen(false)}
        title="Register New Patient"
        subtitle="Phone numbers are normalized (+8801...) and deduplicated globally."
      >
        <form onSubmit={handleCreatePatient} className="space-y-3.5">
          {newPatientError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {newPatientError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
            <input
              required
              value={newPatientForm.fullName}
              onChange={(e) => setNewPatientForm({ ...newPatientForm, fullName: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Phone (BD)</label>
            <input
              required
              placeholder="01712345678"
              value={newPatientForm.phone}
              onChange={(e) => setNewPatientForm({ ...newPatientForm, phone: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">DOB</label>
              <input
                type="date"
                value={newPatientForm.dob}
                onChange={(e) => setNewPatientForm({ ...newPatientForm, dob: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
              <select
                value={newPatientForm.gender}
                onChange={(e) => setNewPatientForm({ ...newPatientForm, gender: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Optional</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Registered Branch</label>
            <select
              value={newPatientForm.registeredBranchId}
              onChange={(e) =>
                setNewPatientForm({ ...newPatientForm, registeredBranchId: e.target.value })
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewPatientOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Register Patient
            </button>
          </div>
        </form>
      </Modal>

      {/* Patient History Modal */}
      <Modal
        open={Boolean(historyModal)}
        onClose={() => setHistoryModal(null)}
        title={historyModal ? `${historyModal.patient.fullName} (${historyModal.patient.mrn})` : ""}
        subtitle="Cross-branch medical history"
        maxWidthClass="max-w-3xl"
      >
        {historyModal && (
          <div className="space-y-4 text-sm">
            <div>
              <h3 className="font-semibold text-slate-800 mb-1.5">
                Appointments ({historyModal.appointments.length})
              </h3>
              <ul className="space-y-1.5">
                {historyModal.appointments.map((a) => (
                  <li
                    key={a.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  >
                    <span>
                      <strong>#{a.tokenNumber}</strong> · {a.branch.code} ·{" "}
                      {a.session.doctor.user.fullName} ({formatDate(a.session.sessionDate)})
                    </span>
                    <StatusBadge status={a.status} />
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="font-semibold text-slate-800 mb-1.5">
                Lab Orders ({historyModal.labOrders.length})
              </h3>
              <ul className="space-y-1.5">
                {historyModal.labOrders.map((l) => (
                  <li
                    key={l.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  >
                    <span>
                      <code className="font-mono">{l.sampleBarcode}</code> · {l.test.name} ({l.branch.code})
                    </span>
                    <StatusBadge status={l.status} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Modal>

      {/* Order Lab Modal */}
      <Modal
        open={Boolean(labOrderPatient)}
        onClose={() => setLabOrderPatient(null)}
        title="Order Diagnostic Lab Test"
        subtitle={labOrderPatient ? `${labOrderPatient.fullName} (${labOrderPatient.mrn})` : undefined}
      >
        <form onSubmit={handleOrderLab} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Diagnostic Test</label>
            <select
              value={labTestId}
              onChange={(e) => setLabTestId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {tests.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} — {t.name} ({formatBdt(t.fee)})
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setLabOrderPatient(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Create Lab Order &amp; Invoice
            </button>
          </div>
        </form>
      </Modal>

      {/* Collect Payment Modal */}
      <Modal
        open={Boolean(payInvoice)}
        onClose={() => setPayInvoice(null)}
        title="Collect Payment"
        subtitle={payInvoice ? `Balance due: ${formatBdt(payInvoice.balanceDue)}` : undefined}
      >
        <form onSubmit={handleCollectPayment} className="space-y-3.5">
          {payReplayBadge && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900">
              X-Idempotent-Replay: true — duplicate payment prevented!
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Amount (BDT)</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Method</label>
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="CASH">CASH</option>
              <option value="CARD">CARD</option>
              <option value="MOBILE_BANKING">MOBILE BANKING</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Note</label>
            <input
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
              placeholder="Counter payment"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <p className="text-[11px] font-mono text-slate-500">Idempotency-Key: {payKey}</p>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayInvoice(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Close
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Record Payment
            </button>
          </div>
        </form>
      </Modal>

      {/* Discount Modal */}
      <Modal
        open={Boolean(discountInvoice)}
        onClose={() => setDiscountInvoice(null)}
        title="Apply Discount"
        subtitle={
          discountInvoice
            ? `Subtotal: ${formatBdt(discountInvoice.subtotal)} · Version v${discountInvoice.version}`
            : undefined
        }
      >
        <form onSubmit={handleApplyDiscount} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Discount Amount (BDT)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Reason (min 3 chars)</label>
            <input
              required
              minLength={3}
              value={discountReason}
              onChange={(e) => setDiscountReason(e.target.value)}
              placeholder="Senior citizen discount"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDiscountInvoice(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Save Discount
            </button>
          </div>
        </form>
      </Modal>

      {/* Refund Modal */}
      <Modal
        open={Boolean(refundInvoice)}
        onClose={() => setRefundInvoice(null)}
        title="Issue Refund"
        subtitle={
          refundInvoice ? `Refundable paid amount: ${formatBdt(refundInvoice.paidAmount)}` : undefined
        }
      >
        <form onSubmit={handleRefund} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Refund Amount (BDT)</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Method</label>
            <select
              value={refundMethod}
              onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="CASH">CASH</option>
              <option value="CARD">CARD</option>
              <option value="MOBILE_BANKING">MOBILE BANKING</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Reason (min 5 chars)</label>
            <input
              required
              minLength={5}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Session cancelled by doctor"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <p className="text-[11px] font-mono text-slate-500">Idempotency-Key: {refundKey}</p>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRefundInvoice(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-purple-700 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-800"
            >
              Issue Refund
            </button>
          </div>
        </form>
      </Modal>

      {/* Printable Receipt Modal */}
      <Modal
        open={Boolean(receiptInvoice)}
        onClose={() => setReceiptInvoice(null)}
        title="MedFlow Official Receipt"
        subtitle={receiptInvoice ? `${receiptInvoice.branch.name} · ${receiptInvoice.referenceType}` : undefined}
        printable
      >
        {receiptInvoice && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <div>
                <p className="text-slate-500">Patient</p>
                <p className="font-semibold text-slate-900">{receiptInvoice.patient?.fullName}</p>
              </div>
              <div>
                <p className="text-slate-500">MRN</p>
                <p className="font-mono font-semibold text-slate-900">{receiptInvoice.patient?.mrn}</p>
              </div>
              <div>
                <p className="text-slate-500">Status</p>
                <StatusBadge status={receiptInvoice.status} />
              </div>
              <div>
                <p className="text-slate-500">Issued</p>
                <p className="font-semibold text-slate-900">{formatDateTime(receiptInvoice.createdAt)}</p>
              </div>
            </div>

            <div className="space-y-1.5 border-y border-slate-200 py-3 tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-600">Subtotal</span>
                <span>{formatBdt(receiptInvoice.subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Discount</span>
                <span>-{formatBdt(receiptInvoice.discount)}</span>
              </div>
              <div className="flex justify-between font-semibold text-slate-900">
                <span>Total Due</span>
                <span>{formatBdt(receiptInvoice.totalDue)}</span>
              </div>
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>Paid Amount</span>
                <span>{formatBdt(receiptInvoice.paidAmount)}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-slate-900 pt-1 border-t border-slate-100">
                <span>Balance Due</span>
                <span>{formatBdt(receiptInvoice.balanceDue)}</span>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase text-slate-500 mb-2">
                Payment Ledger ({receiptInvoice.payments.length})
              </h3>
              {receiptInvoice.payments.length === 0 ? (
                <p className="text-xs text-slate-500">No payments recorded.</p>
              ) : (
                <div className="space-y-1.5">
                  {receiptInvoice.payments.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between text-xs rounded-lg border border-slate-200 px-3 py-2"
                    >
                      <div>
                        <span className="font-semibold">{p.method}</span> ·{" "}
                        <span className="text-slate-500">{formatDateTime(p.createdAt)}</span>
                        {p.note && <p className="text-slate-500">{p.note}</p>}
                      </div>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          p.amount < 0 ? "text-purple-700" : "text-emerald-700"
                        }`}
                      >
                        {formatBdt(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="no-print flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Receipt
              </button>
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
