"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogIn, Sparkles, UserPlus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { useToast } from "@/components/Toast";
import { apiFetch, ApiError } from "@/lib/api";
import { getRoleHomeRoute } from "@/lib/format";
import type { Branch } from "@/lib/types";

const DEMO_ACCOUNTS = [
  { label: "System Admin", role: "ADMIN", branch: "All Branches", email: "admin@medflow.local", route: "/admin" },
  { label: "Dr. Nadia Rahman", role: "DOCTOR", branch: "Cardiology · DHM", email: "doctor1@medflow.local", route: "/doctor" },
  { label: "Dr. Tanvir Ahmed", role: "DOCTOR", branch: "Medicine · UTR", email: "doctor2@medflow.local", route: "/doctor" },
  { label: "Receptionist", role: "RECEPTIONIST", branch: "DHM Desk", email: "reception@medflow.local", route: "/reception" },
  { label: "Lab Tech", role: "LAB_TECH", branch: "DHM Lab", email: "labtech@medflow.local", route: "/lab" },
  { label: "Pathologist", role: "PATHOLOGIST", branch: "DHM Pathology", email: "pathologist@medflow.local", route: "/lab" },
  { label: "Arifur Rahman", role: "PATIENT", branch: "MED-2026-0001", email: "patient1@medflow.local", route: "/patient" },
];

export default function LoginPage() {
  const { login, register } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Login form state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // Register form state
  const [fullName, setFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("");
  const [branchId, setBranchId] = useState("");

  useEffect(() => {
    let active = true;
    apiFetch<{ branches: Branch[] }>("/api/branches", { token: null })
      .then(({ data }) => {
        if (!active) return;
        setBranches(data.branches);
        if (data.branches.length > 0) setBranchId(data.branches[0].id);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const performLogin = async (targetEmail: string, targetPassword: string) => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const signedInUser = await login(targetEmail, targetPassword);
      showToast(`Signed in as ${signedInUser.fullName}`, "success");
      router.push(getRoleHomeRoute(signedInUser.role));
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Failed to sign in.";
      setErrorMsg(msg);
      showToast(msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performLogin(email, password);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const user = await register({
        fullName,
        email: regEmail,
        password: regPassword,
        phone,
        dob: dob || undefined,
        gender: gender || undefined,
        branchId: branchId || undefined,
      });
      showToast(`Registered! Your MRN is ${user.mrn ?? "assigned"}.`, "success");
      router.push("/patient");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Registration failed.";
      setErrorMsg(msg);
      showToast(msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell maxWidthClass="max-w-6xl">
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex rounded-xl bg-slate-100 p-1 mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setErrorMsg(null);
                }}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition-colors ${
                  mode === "login"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <LogIn className="h-4 w-4" />
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setErrorMsg(null);
                }}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition-colors ${
                  mode === "register"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <UserPlus className="h-4 w-4" />
                Register Patient
              </button>
            </div>

            {errorMsg && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
                {errorMsg}
              </div>
            )}

            {mode === "login" ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@medflow.local"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors"
                >
                  {submitting ? "Signing in..." : "Sign In"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nusrat Jahan"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="patient@example.com"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Phone (BD)</label>
                    <input
                      type="text"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01711223344"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Min 8 chars"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Date of Birth</label>
                    <input
                      type="date"
                      value={dob}
                      onChange={(e) => setDob(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                    >
                      <option value="">Optional</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Home Branch</label>
                  <select
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors"
                >
                  {submitting ? "Creating account..." : "Create Patient Account"}
                </button>
              </form>
            )}
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-teal-600" />
                  Quick Demo Accounts
                </h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  Fictional seeded accounts for role testing. All share password{" "}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800">
                    Demo@1234
                  </code>
                  . Click any card to sign in immediately.
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setMode("login");
                    setEmail(acct.email);
                    setPassword("Demo@1234");
                    void performLogin(acct.email, "Demo@1234");
                  }}
                  className="text-left rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 hover:border-teal-400 hover:bg-teal-50/50 transition-colors disabled:opacity-60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{acct.label}</span>
                    <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-bold text-teal-800">
                      {acct.role}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{acct.branch}</p>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 font-mono">
                    <span>{acct.email}</span>
                    <span className="text-teal-700 font-sans font-semibold">{acct.route}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
