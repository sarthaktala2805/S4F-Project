import {
  Ban,
  CheckCircle2,
  HelpCircle,
  Sparkles,
} from "lucide-react";
import {
  PROVENANCE_STATUS_LABELS,
  type ProvenanceStatus,
  type ProvenanceSummary,
} from "@/types/vehicle";

interface StatusStyleConfig {
  badgeClasses: string;
  dotClasses: string;
  icon: typeof CheckCircle2;
  label: string;
}

const STATUS_STYLE_MAP: Record<ProvenanceStatus, StatusStyleConfig> = {
  verified: {
    badgeClasses: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    dotClasses: "bg-emerald-400",
    icon: CheckCircle2,
    label: PROVENANCE_STATUS_LABELS.verified,
  },
  estimated: {
    badgeClasses: "border-amber-500/40 bg-amber-500/15 text-amber-300",
    dotClasses: "bg-amber-400",
    icon: Sparkles,
    label: PROVENANCE_STATUS_LABELS.estimated,
  },
  unknown: {
    badgeClasses: "border-slate-600/60 bg-slate-800/80 text-slate-300",
    dotClasses: "bg-slate-400",
    icon: HelpCircle,
    label: PROVENANCE_STATUS_LABELS.unknown,
  },
  unavailable: {
    badgeClasses: "border-rose-500/40 bg-rose-500/15 text-rose-300",
    dotClasses: "bg-rose-400",
    icon: Ban,
    label: PROVENANCE_STATUS_LABELS.unavailable,
  },
};

export interface ProvenanceBadgeProps {
  status: ProvenanceStatus;
  compact?: boolean;
}

export function ProvenanceBadge({ status, compact = false }: ProvenanceBadgeProps) {
  const config = STATUS_STYLE_MAP[status] ?? STATUS_STYLE_MAP.unknown;
  const Icon = config.icon;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-medium ${config.badgeClasses} ${
        compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"
      }`}
    >
      <Icon className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} aria-hidden="true" />
      <span>{config.label}</span>
    </span>
  );
}

export interface ProvenanceSummaryStripProps {
  summary: ProvenanceSummary;
}

export function ProvenanceSummaryStrip({ summary }: ProvenanceSummaryStripProps) {
  const items: Array<{ status: ProvenanceStatus; count: number }> = [
    { status: "verified", count: summary.verified_count },
    { status: "estimated", count: summary.estimated_count },
    { status: "unknown", count: summary.unknown_count },
    { status: "unavailable", count: summary.unavailable_count },
  ];

  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      aria-label={`Provenance summary across ${summary.total_fields} tracked specifications`}
    >
      {items.map(({ status, count }) => {
        const config = STATUS_STYLE_MAP[status];
        return (
          <span
            key={status}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${config.badgeClasses}`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${config.dotClasses}`}
              aria-hidden="true"
            />
            <span>
              {count} {config.label}
            </span>
          </span>
        );
      })}
    </div>
  );
}

export type SpecRawValue = number | string | string[] | null | undefined;

export function isSpecValueMissing(value: SpecRawValue): boolean {
  if (value === null || value === undefined) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every((item) => item.trim().length === 0);
  }
  if (typeof value === "string") {
    return value.trim().length === 0;
  }
  return !Number.isFinite(value);
}

export function formatSpecValue(
  value: SpecRawValue,
  unit?: string,
  fallbackStatus?: ProvenanceStatus
): string {
  const fallbackLabel =
    fallbackStatus === "unavailable" ? "Unavailable" : "Unknown";

  if (value === null || value === undefined) {
    return fallbackLabel;
  }

  if (Array.isArray(value)) {
    const cleaned = value.map((item) => item.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      return fallbackLabel;
    }
    return cleaned.join(", ");
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      return fallbackLabel;
    }
    return unit ? `${trimmed} ${unit}` : trimmed;
  }

  if (!Number.isFinite(value)) {
    return fallbackLabel;
  }

  const formattedNumber = Number.isInteger(value)
    ? String(value)
    : String(Number(value.toFixed(3)));

  return unit ? `${formattedNumber} ${unit}` : formattedNumber;
}
