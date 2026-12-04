"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Flag, LogIn, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { submitCorrectionReport } from "@/lib/adminApi";
import { ApiError } from "@/lib/vehiclesApi";
import {
  REPORT_TARGET_TYPE_LABELS,
  type ReportResponse,
  type ReportTargetType,
} from "@/types/admin";

export interface ReportIssueModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetType: ReportTargetType;
  targetId?: number | null;
  targetLabel: string;
  suggestedFieldNames?: string[];
}

function isValidOptionalHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) {
    return true;
  }
  if (/\s/.test(trimmed)) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  return lower.startsWith("https://") || lower.startsWith("http://");
}

export default function ReportIssueModal({
  isOpen,
  onClose,
  targetType,
  targetId = null,
  targetLabel,
  suggestedFieldNames = [],
}: ReportIssueModalProps) {
  const { isAuthenticated, token } = useAuth();

  const [fieldName, setFieldName] = useState("");
  const [suggestedValue, setSuggestedValue] = useState("");
  const [description, setDescription] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submittedReport, setSubmittedReport] = useState<ReportResponse | null>(
    null
  );

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setFieldName("");
    setSuggestedValue("");
    setDescription("");
    setSourceUrl("");
    setErrorMessage(null);
    setSubmittedReport(null);
  }, [isOpen, targetType, targetId, targetLabel]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAuthenticated || !token) {
      return;
    }

    setErrorMessage(null);
    const cleanedDescription = description.trim();
    if (cleanedDescription.length < 5) {
      setErrorMessage(
        "Please enter an issue description of at least 5 characters."
      );
      return;
    }

    if (!isValidOptionalHttpUrl(sourceUrl)) {
      setErrorMessage(
        "Reference source URL must start with http:// or https:// without spaces."
      );
      return;
    }

    setSubmitting(true);
    try {
      const created = await submitCorrectionReport(token, {
        target_type: targetType,
        target_id: targetId ?? null,
        field_name: fieldName.trim() || null,
        suggested_value: suggestedValue.trim() || null,
        description: cleanedDescription,
        source_url: sourceUrl.trim() || null,
      });
      setSubmittedReport(created);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.detail);
      } else if (err instanceof Error && err.message.trim().length > 0) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage("Unable to submit correction report. Please retry.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-issue-modal-title"
        className="w-full max-w-lg rounded-3xl border border-cyan-500/30 bg-[#081028] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
              <Flag className="h-3 w-3" aria-hidden="true" />
              <span>{REPORT_TARGET_TYPE_LABELS[targetType]} Correction</span>
            </div>
            <h2
              id="report-issue-modal-title"
              className="text-lg font-bold text-white"
            >
              Report Data Issue — {targetLabel}
            </h2>
            {targetId !== null && (
              <p className="text-xs text-slate-400">
                Target Reference: {targetType} #{targetId}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close report modal"
            className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-300 transition-colors hover:border-cyan-400/50 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!isAuthenticated || !token ? (
          <div className="mt-5 space-y-4">
            <p className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 text-sm text-slate-300">
              Sign in to your VoltPath account to submit specification,
              charging station, or route corrections for administrator review.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500"
              >
                Cancel
              </button>
              <Link
                href="/auth"
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-300"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign In to Submit Report</span>
              </Link>
            </div>
          </div>
        ) : submittedReport ? (
          <div className="mt-5 space-y-4">
            <div
              role="status"
              className="space-y-2 rounded-2xl border border-emerald-500/40 bg-emerald-950/25 p-4 text-sm text-emerald-100"
            >
              <div className="flex items-center gap-2 font-bold text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Correction Report #{submittedReport.id} Submitted</span>
              </div>
              <p className="text-xs text-emerald-100/90">
                Thank you for improving VoltPath data provenance. Your report is
                now queued with status{" "}
                <span className="font-semibold">{submittedReport.status}</span>{" "}
                for administrator verification.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setSubmittedReport(null);
                  setFieldName("");
                  setSuggestedValue("");
                  setDescription("");
                  setSourceUrl("");
                  setErrorMessage(null);
                }}
                className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-400/50"
              >
                Submit Another
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-cyan-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-300"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4 text-xs">
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-rose-200"
              >
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-rose-300"
                  aria-hidden="true"
                />
                <span>{errorMessage}</span>
              </div>
            )}

            {suggestedFieldNames.length > 0 && (
              <div className="space-y-1.5">
                <p className="font-medium text-slate-400">
                  Quick-select attribute
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedFieldNames.slice(0, 8).map((suggested) => (
                    <button
                      key={suggested}
                      type="button"
                      onClick={() => setFieldName(suggested)}
                      className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                        fieldName === suggested
                          ? "border-cyan-400 bg-cyan-500/15 text-cyan-200"
                          : "border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-400/50"
                      }`}
                    >
                      {suggested}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-medium text-slate-300">
                  Field / Attribute (optional)
                </span>
                <input
                  type="text"
                  value={fieldName}
                  onChange={(e) => setFieldName(e.target.value)}
                  placeholder="e.g., claimed_range_km"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-300">
                  Suggested Value (optional)
                </span>
                <input
                  type="text"
                  value={suggestedValue}
                  onChange={(e) => setSuggestedValue(e.target.value)}
                  placeholder="e.g., 465 km (ARAI)"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-medium text-slate-300">
                Issue Description *
              </span>
              <textarea
                rows={3}
                required
                minLength={5}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what needs correction and cite official OEM/homologation/station evidence..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-slate-300">
                Reference / Source URL (optional)
              </span>
              <input
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </label>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 font-semibold text-slate-200 hover:border-slate-500"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-cyan-400 px-4 py-2 font-bold text-slate-950 transition-colors hover:bg-cyan-300 disabled:opacity-50"
              >
                {submitting ? "Submitting..." : "Submit Correction Report"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
