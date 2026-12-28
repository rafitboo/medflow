"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Activity, BookOpen, LogIn, LogOut, Radio, ShieldCheck } from "lucide-react";
import { API_BASE_URL } from "@/lib/config";
import { formatRoleLabel, getRoleHomeRoute } from "@/lib/format";
import { useAuth } from "./AuthProvider";

interface AppShellProps {
  children: React.ReactNode;
  maxWidthClass?: string;
}

export function AppShell({ children, maxWidthClass = "max-w-7xl" }: AppShellProps) {
  const { user, logout, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const homeRoute = user ? getRoleHomeRoute(user.role) : null;

  const handleSignOut = () => {
    logout();
    router.push("/login");
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className={`mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 ${maxWidthClass}`}>
          <div className="flex items-center gap-5">
            <Link href="/" className="flex items-center gap-2 font-bold text-slate-900 tracking-tight">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white shadow-sm">
                <Activity className="h-5 w-5" />
              </span>
              <span className="text-lg">MedFlow</span>
            </Link>

            <nav className="flex items-center gap-1 sm:gap-2 text-sm">
              <Link
                href="/queue"
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition-colors ${
                  pathname === "/queue"
                    ? "bg-teal-50 text-teal-800"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Radio className="h-4 w-4 text-teal-600" />
                <span>Live Queue</span>
              </Link>

              {homeRoute && (
                <Link
                  href={homeRoute}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition-colors ${
                    pathname === homeRoute
                      ? "bg-teal-50 text-teal-800"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <ShieldCheck className="h-4 w-4 text-teal-600" />
                  <span>My Console</span>
                </Link>
              )}

              <a
                href={`${API_BASE_URL}/api/docs`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <BookOpen className="h-4 w-4" />
                <span className="hidden sm:inline">API Docs</span>
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {loading ? (
              <span className="text-xs text-slate-400">Checking session...</span>
            ) : user ? (
              <>
                <div className="hidden md:flex items-center gap-2 text-right">
                  <div>
                    <p className="text-xs font-semibold text-slate-800 leading-tight">{user.fullName}</p>
                    <p className="text-[11px] text-slate-500 leading-tight">{user.email}</p>
                  </div>
                </div>
                <span className="inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                  {formatRoleLabel(user.role)}
                </span>
                {user.branch?.code && (
                  <span className="hidden sm:inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {user.branch.code}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className={`flex-1 mx-auto w-full px-4 py-6 sm:px-6 ${maxWidthClass}`}>{children}</main>

      <footer className="no-print border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        MedFlow Multi-Branch Healthcare &amp; Diagnostic Center Platform · Fictional demo data for engineering evaluation
      </footer>
    </div>
  );
}
