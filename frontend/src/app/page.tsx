import Link from "next/link";
import {
  Activity,
  BookOpen,
  Database,
  FileCheck2,
  GitBranch,
  Lock,
  Radio,
  Receipt,
  ShieldAlert,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { API_BASE_URL } from "@/lib/config";

const HIGHLIGHTS = [
  {
    icon: Database,
    title: "Concurrency-Safe Booking",
    description:
      "PostgreSQL FOR UPDATE row locks + partial unique indexes eliminate double-booking races and enforce strictly monotonic tokens.",
  },
  {
    icon: Radio,
    title: "Zero-PII Live SSE Queue",
    description:
      "Real-time waiting-room board powered by Server-Sent Events showing token progress and wait estimates with zero patient PII.",
  },
  {
    icon: GitBranch,
    title: "Cross-Branch Global MRN",
    description:
      "Normalized Bangladesh phone deduplication prevents duplicate records across Dhanmondi and Uttara branches.",
  },
  {
    icon: FileCheck2,
    title: "Role-Gated Lab State Machine",
    description:
      "Strict clinical separation of duties: Lab Tech executes assays, Pathologist approves/publishes. Draft results stay masked.",
  },
  {
    icon: Receipt,
    title: "Idempotent Billing Ledger",
    description:
      "Exact integer-cent math, Idempotency-Key retries, overpayment guards, partial payments, and negative-row refunds.",
  },
  {
    icon: ShieldAlert,
    title: "Optimistic Locking & Audit Logs",
    description:
      "Version checks return HTTP 409 on stale updates while transactional append-only audit logs record every critical mutation.",
  },
];

export default function HomePage() {
  return (
    <AppShell>
      <section className="rounded-3xl border border-slate-200 bg-white px-6 py-12 sm:px-12 sm:py-16 shadow-sm">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800 mb-5">
            <Activity className="h-3.5 w-3.5" />
            <span>Multi-Branch Healthcare &amp; Diagnostic Center Platform</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-tight">
            Clinical operations engineered for correctness under concurrency.
          </h1>

          <p className="mt-4 text-base sm:text-lg text-slate-600 leading-relaxed">
            MedFlow unifies Dhanmondi and Uttara diagnostic centers with real-time queue displays,
            atomic emergency session cancellation, role-isolated diagnostics, and verifiable
            financial ledgers backed by PostgreSQL invariants.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/queue"
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-teal-800 transition-colors"
            >
              <Radio className="h-4 w-4" />
              Live Queue Board
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
            >
              <Lock className="h-4 w-4 text-teal-700" />
              Sign In / Demo Portal
            </Link>
            <a
              href={`${API_BASE_URL}/api/docs`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <BookOpen className="h-4 w-4" />
              Swagger API Docs
            </a>
          </div>
        </div>
      </section>

      <section className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
          <div
            key={title}
            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm hover:border-teal-200 transition-colors"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 border border-teal-100">
              <Icon className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-slate-900">{title}</h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{description}</p>
          </div>
        ))}
      </section>
    </AppShell>
  );
}
