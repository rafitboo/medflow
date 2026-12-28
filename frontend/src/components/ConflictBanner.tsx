"use client";

import React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

interface ConflictBannerProps {
  message?: string;
  onReload: () => void;
  onDismiss?: () => void;
}

export function ConflictBanner({ message, onReload, onDismiss }: ConflictBannerProps) {
  return (
    <div
      role="alert"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 shadow-sm"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
        <div className="text-sm">
          <p className="font-semibold">Version Conflict (HTTP 409)</p>
          <p className="text-amber-800">
            {message ||
              "This record was updated by another user. Reload the latest version before trying again."}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
          >
            Dismiss
          </button>
        )}
        <button
          type="button"
          onClick={onReload}
          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Reload Latest
        </button>
      </div>
    </div>
  );
}
