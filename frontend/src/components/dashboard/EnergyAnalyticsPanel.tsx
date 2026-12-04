"use client";

import { Activity, BarChart3, Info, Route, Zap } from "lucide-react";
import type {
  CategoryEnergyBreakdown,
  EnergyAnalyticsSummary,
  JourneyAnalyticsPoint,
  MethodEnergyBreakdown,
} from "@/types/dashboard";
import type { CalculationMethod } from "@/types/predict";
import { VEHICLE_CATEGORY_LABELS } from "@/types/vehicle";

export interface EnergyAnalyticsPanelProps {
  analytics: EnergyAnalyticsSummary;
}

const METHOD_DISPLAY_LABELS: Record<CalculationMethod, string> = {
  physics: "Physics Model (physics)",
  ml_empirical: "Empirical ML (ml_empirical)",
};

function formatNumber(value: number, decimals = 2): string {
  return value.toFixed(decimals);
}

function formatCategoryLabel(
  category: CategoryEnergyBreakdown["vehicle_category"]
): string {
  if (category === "unspecified") {
    return "Unspecified EV";
  }
  return VEHICLE_CATEGORY_LABELS[category] ?? category;
}

function truncateLabel(text: string, maxLength = 12): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxLength - 1)}…`;
}

function formatSignedDelta(deltaPercent: number | null): string {
  if (deltaPercent === null) {
    return "Not logged yet";
  }
  const sign = deltaPercent > 0 ? "+" : "";
  return `${sign}${deltaPercent.toFixed(1)}%`;
}

function PredictedVsActualChart({
  series,
}: {
  series: JourneyAnalyticsPoint[];
}) {
  if (series.length === 0) {
    return (
      <div
        data-testid="energy-chart-empty"
        className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-700/80 bg-slate-950/50 px-6 py-10 text-center"
      >
        <BarChart3 className="mb-2 h-7 w-7 text-cyan-400/70" />
        <p className="text-sm font-medium text-slate-200">
          No journey energy series recorded yet
        </p>
        <p className="mt-1 max-w-md text-xs text-slate-400">
          Log your first trip in Journey Logger above to visualize predicted kWh
          versus driver-logged actual kWh.
        </p>
      </div>
    );
  }

  const displayed = series.slice(-10);
  const maxKwh = Math.max(
    1,
    ...displayed.flatMap((point) => [
      point.predicted_kwh,
      point.actual_kwh ?? 0,
    ])
  );

  const svgWidth = 720;
  const svgHeight = 260;
  const margin = { top: 20, right: 20, bottom: 54, left: 52 };
  const plotWidth = svgWidth - margin.left - margin.right;
  const plotHeight = svgHeight - margin.top - margin.bottom;
  const slotWidth = plotWidth / displayed.length;
  const barWidth = Math.min(24, Math.max(10, slotWidth * 0.28));
  const barGap = 4;

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-medium text-slate-300">
          Recent Journeys: Predicted vs. Logged Actual Energy (kWh)
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-cyan-400" />
            Predicted kWh
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" />
            Logged Actual kWh
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-400">
            <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-slate-500" />
            Actual not logged
          </span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-800/80 bg-slate-950/70 p-3">
        <svg
          role="img"
          aria-label="Predicted vs actual trip energy chart"
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="h-64 w-full min-w-[480px]"
        >
          <title>Predicted vs actual trip energy consumption in kWh</title>

          {gridTicks.map((ratio) => {
            const y = margin.top + plotHeight * (1 - ratio);
            const labelValue = maxKwh * ratio;
            return (
              <g key={ratio}>
                <line
                  x1={margin.left}
                  y1={y}
                  x2={svgWidth - margin.right}
                  y2={y}
                  stroke="#1e293b"
                  strokeWidth={1}
                  strokeDasharray={ratio === 0 ? undefined : "3 3"}
                />
                <text
                  x={margin.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="#94a3b8"
                  fontSize="11"
                >
                  {labelValue.toFixed(1)}
                </text>
              </g>
            );
          })}

          <text
            x={14}
            y={margin.top + plotHeight / 2}
            textAnchor="middle"
            transform={`rotate(-90 14 ${margin.top + plotHeight / 2})`}
            fill="#94a3b8"
            fontSize="11"
          >
            Energy (kWh)
          </text>

          {displayed.map((point, index) => {
            const centerX = margin.left + slotWidth * index + slotWidth / 2;
            const predHeight = Math.max(
              2,
              (point.predicted_kwh / maxKwh) * plotHeight
            );
            const predY = margin.top + plotHeight - predHeight;
            const predX = centerX - barWidth - barGap / 2;
            const actualX = centerX + barGap / 2;
            const hasActual = point.actual_kwh !== null;
            const actualHeight = hasActual
              ? Math.max(2, ((point.actual_kwh ?? 0) / maxKwh) * plotHeight)
              : 0;
            const actualY = margin.top + plotHeight - actualHeight;

            return (
              <g key={point.journey_id}>
                <rect
                  x={predX}
                  y={predY}
                  width={barWidth}
                  height={predHeight}
                  rx={3}
                  fill="#22d3ee"
                >
                  <title>
                    {`${point.title} (${point.calculation_method}): Predicted ${point.predicted_kwh.toFixed(2)} kWh (${point.wh_per_km_predicted.toFixed(0)} Wh/km)`}
                  </title>
                </rect>

                {hasActual ? (
                  <rect
                    x={actualX}
                    y={actualY}
                    width={barWidth}
                    height={actualHeight}
                    rx={3}
                    fill="#34d399"
                  >
                    <title>
                      {`${point.title}: Actual ${(point.actual_kwh ?? 0).toFixed(2)} kWh (${(point.wh_per_km_actual ?? 0).toFixed(0)} Wh/km)`}
                    </title>
                  </rect>
                ) : (
                  <rect
                    x={actualX}
                    y={margin.top + plotHeight - 16}
                    width={barWidth}
                    height={16}
                    rx={3}
                    fill="none"
                    stroke="#475569"
                    strokeWidth={1}
                    strokeDasharray="2 2"
                  >
                    <title>{`${point.title}: Actual kWh not logged yet`}</title>
                  </rect>
                )}

                <text
                  x={centerX}
                  y={margin.top + plotHeight + 16}
                  textAnchor="middle"
                  fill="#cbd5e1"
                  fontSize="11"
                >
                  {truncateLabel(point.title, 11)}
                </text>
                <text
                  x={centerX}
                  y={margin.top + plotHeight + 31}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="10"
                >
                  {point.calculation_method === "ml_empirical"
                    ? "ML"
                    : "Physics"}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function MethodBreakdownList({
  items,
}: {
  items: MethodEnergyBreakdown[];
}) {
  if (items.length === 0) {
    return (
      <p className="text-xs text-slate-400">
        No calculation method breakdown available yet.
      </p>
    );
  }

  const maxPredicted = Math.max(
    1,
    ...items.map((item) => item.total_predicted_kwh)
  );

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const predictedPct = Math.min(
          100,
          Math.round((item.total_predicted_kwh / maxPredicted) * 100)
        );
        const actualPct =
          item.total_actual_kwh !== null
            ? Math.min(
                100,
                Math.round((item.total_actual_kwh / maxPredicted) * 100)
              )
            : 0;

        return (
          <div
            key={item.calculation_method}
            className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-100">
                {METHOD_DISPLAY_LABELS[item.calculation_method]}
              </span>
              <span className="text-xs text-slate-400">
                {item.journey_count} trip(s) · {formatNumber(item.total_distance_km, 1)} km
              </span>
            </div>

            <div className="mt-2.5 space-y-1.5 text-xs">
              <div>
                <div className="flex justify-between text-cyan-200">
                  <span>Predicted</span>
                  <span>
                    {formatNumber(item.total_predicted_kwh)} kWh
                    {item.average_predicted_wh_per_km !== null
                      ? ` (${formatNumber(item.average_predicted_wh_per_km, 1)} Wh/km)`
                      : ""}
                  </span>
                </div>
                <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-cyan-400"
                    style={{ width: `${predictedPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-emerald-200">
                  <span>Actual ({item.logged_actual_count} logged)</span>
                  <span>
                    {item.total_actual_kwh !== null
                      ? `${formatNumber(item.total_actual_kwh)} kWh${
                          item.average_actual_wh_per_km !== null
                            ? ` (${formatNumber(item.average_actual_wh_per_km, 1)} Wh/km)`
                            : ""
                        }`
                      : "Not logged yet"}
                  </span>
                </div>
                {item.total_actual_kwh !== null && (
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-400"
                      style={{ width: `${actualPct}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CategoryBreakdownList({
  items,
}: {
  items: CategoryEnergyBreakdown[];
}) {
  if (items.length === 0) {
    return (
      <p className="text-xs text-slate-400">
        No EV category breakdown available yet.
      </p>
    );
  }

  const maxDistance = Math.max(1, ...items.map((item) => item.total_distance_km));

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const widthPct = Math.min(
          100,
          Math.max(4, Math.round((item.total_distance_km / maxDistance) * 100))
        );
        return (
          <div
            key={item.vehicle_category}
            className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-100">
                {formatCategoryLabel(item.vehicle_category)}
              </span>
              <span className="text-slate-400">
                {item.journey_count} trip(s) · {formatNumber(item.total_distance_km, 1)} km
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-indigo-400"
                style={{ width: `${widthPct}%` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-slate-300">
              <span>
                Predicted: {formatNumber(item.total_predicted_kwh)} kWh
              </span>
              <span>
                Actual:{" "}
                {item.total_actual_kwh !== null
                  ? `${formatNumber(item.total_actual_kwh)} kWh`
                  : "Not logged yet"}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function EnergyAnalyticsPanel({
  analytics,
}: EnergyAnalyticsPanelProps) {
  const hasActual = analytics.total_actual_kwh !== null;

  return (
    <section
      aria-labelledby="energy-analytics-heading"
      className="space-y-6 rounded-3xl border border-slate-800/80 bg-slate-900/50 p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
            Personal Telemetry &amp; Estimates
          </p>
          <h2
            id="energy-analytics-heading"
            className="mt-1 text-xl font-bold text-slate-50"
          >
            Personal Energy Analytics
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Track distance, model-predicted consumption, and user-logged real-world
            energy across your trips.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border border-slate-700/80 bg-slate-950/70 px-3 py-1.5 text-xs text-slate-300">
          <Activity className="h-3.5 w-3.5 text-cyan-300" />
          <span>
            {analytics.logged_actual_count} of {analytics.journey_count} trip(s)
            with logged actuals
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
            <Route className="h-3.5 w-3.5 text-cyan-300" />
            <span>Total Distance</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-50">
            {formatNumber(analytics.total_distance_km, 1)} km
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {analytics.journey_count} logged trip(s)
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
            <Zap className="h-3.5 w-3.5 text-cyan-300" />
            <span>Total Predicted Energy</span>
          </div>
          <p className="mt-2 text-2xl font-bold text-cyan-300">
            {formatNumber(analytics.total_predicted_kwh)} kWh
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Physics &amp; ML model output
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
            <Zap className="h-3.5 w-3.5 text-emerald-300" />
            <span>Logged Actual Energy</span>
          </div>
          <p
            data-testid="kpi-actual-energy"
            className={`mt-2 text-2xl font-bold ${
              hasActual ? "text-emerald-300" : "text-slate-300"
            }`}
          >
            {analytics.total_actual_kwh !== null
              ? `${formatNumber(analytics.total_actual_kwh)} kWh`
              : "Not logged yet"}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {hasActual
              ? `Measured across ${analytics.logged_actual_count} trip(s)`
              : "Never estimated or fabricated"}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4">
          <div className="text-xs font-medium text-slate-400">
            Average Efficiency
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-50">
            {analytics.average_predicted_wh_per_km !== null
              ? `${formatNumber(analytics.average_predicted_wh_per_km, 1)} Wh/km`
              : "—"}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {analytics.average_actual_wh_per_km !== null
              ? `Actual: ${formatNumber(analytics.average_actual_wh_per_km, 1)} Wh/km`
              : "Actual: Not logged yet"}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800/80 bg-slate-950/60 p-4">
          <div className="text-xs font-medium text-slate-400">
            Prediction vs. Actual Delta
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-100">
            {formatSignedDelta(analytics.prediction_vs_actual_delta_percent)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Computed over paired trips only
          </p>
        </div>
      </div>

      <PredictedVsActualChart series={analytics.recent_journeys_series} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-200">
            Breakdown by Calculation Method
          </h3>
          <MethodBreakdownList items={analytics.method_breakdown} />
        </div>
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-200">
            Breakdown by EV Category
          </h3>
          <CategoryBreakdownList items={analytics.category_breakdown} />
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-cyan-500/20 bg-cyan-500/5 px-4 py-3 text-xs text-slate-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
        <p>
          <strong className="font-semibold text-slate-100">
            Data Honesty Notice:
          </strong>{" "}
          Predicted energy reflects <code className="text-cyan-300">physics</code>{" "}
          or <code className="text-cyan-300">ml_empirical</code> model outputs,
          while actual energy appears only when logged by the driver. Trips without
          logged meter values never fabricate actual consumption.
        </p>
      </div>
    </section>
  );
}
