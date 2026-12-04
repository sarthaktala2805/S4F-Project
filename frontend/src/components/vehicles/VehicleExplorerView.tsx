"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Box,
  Check,
  GitCompare,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  ProvenanceSummaryStrip,
  formatSpecValue,
  isSpecValueMissing,
} from "@/components/vehicles/ProvenanceBadge";
import VehiclePhoto from "@/components/vehicles/VehiclePhoto";
import { ApiError, fetchVehicles } from "@/lib/vehiclesApi";
import {
  ALL_VEHICLE_CATEGORIES,
  VEHICLE_CATEGORY_LABELS,
  type VehicleCategory,
  type VehicleFacets,
  type VehicleSortOption,
  type VehicleSummary,
} from "@/types/vehicle";

const PAGE_SIZE = 24;
const MAX_COMPARE_SELECTION = 4;

const SORT_OPTIONS: ReadonlyArray<{ value: VehicleSortOption; label: string }> = [
  { value: "make", label: "Make (A–Z)" },
  { value: "range_desc", label: "Claimed Range (High to Low)" },
  { value: "battery_desc", label: "Battery Capacity (High to Low)" },
  { value: "year_desc", label: "Model Year (Newest)" },
];

function formatVehicleTitle(vehicle: VehicleSummary): string {
  return [vehicle.make, vehicle.model, vehicle.variant].filter(Boolean).join(" ");
}

function renderSpecTextClass(missing: boolean): string {
  return missing
    ? "text-sm font-medium italic text-slate-400"
    : "text-sm font-semibold text-slate-100";
}

export default function VehicleExplorerView() {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<VehicleCategory | "">("");
  const [marketCountry, setMarketCountry] = useState("");
  const [connector, setConnector] = useState("");
  const [minRangeInput, setMinRangeInput] = useState("");
  const [sortBy, setSortBy] = useState<VehicleSortOption>("make");
  const [offset, setOffset] = useState(0);

  const [vehicles, setVehicles] = useState<VehicleSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [facets, setFacets] = useState<VehicleFacets>({
    categories: [],
    market_countries: [],
    connectors: [],
  });
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [selectedCompare, setSelectedCompare] = useState<VehicleSummary[]>([]);
  const [compareLimitHint, setCompareLimitHint] = useState<string | null>(null);

  const activeRequestIdRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setOffset(0);
    }, 150);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchInput]);

  const parsedMinRange = useMemo<number | null>(() => {
    const trimmed = minRangeInput.trim();
    if (!trimmed) {
      return null;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return null;
    }
    return parsed;
  }, [minRangeInput]);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++activeRequestIdRef.current;

    setLoading(true);
    setErrorMessage(null);

    fetchVehicles(
      {
        q: debouncedQuery || undefined,
        category: selectedCategory || undefined,
        market_country: marketCountry || undefined,
        connector: connector || undefined,
        min_range_km: parsedMinRange,
        sort_by: sortBy,
        limit: PAGE_SIZE,
        offset,
      },
      controller.signal
    )
      .then((response) => {
        if (requestId !== activeRequestIdRef.current) {
          return;
        }
        setVehicles(response.items);
        setTotal(response.total);
        setFacets(response.available_facets);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        if (requestId !== activeRequestIdRef.current) {
          return;
        }
        const message =
          err instanceof ApiError
            ? err.detail
            : err instanceof Error
              ? err.message
              : "Failed to load EV catalog.";
        setVehicles([]);
        setTotal(0);
        setErrorMessage(message);
        setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [
    debouncedQuery,
    selectedCategory,
    marketCountry,
    connector,
    parsedMinRange,
    sortBy,
    offset,
    reloadNonce,
  ]);

  const hasActiveFilters = Boolean(
    searchInput.trim() ||
      selectedCategory ||
      marketCountry ||
      connector ||
      minRangeInput.trim() ||
      sortBy !== "make"
  );

  const handleCategoryChange = useCallback((category: VehicleCategory | "") => {
    setSelectedCategory(category);
    setOffset(0);
  }, []);

  const handleResetFilters = useCallback(() => {
    setSearchInput("");
    setDebouncedQuery("");
    setSelectedCategory("");
    setMarketCountry("");
    setConnector("");
    setMinRangeInput("");
    setSortBy("make");
    setOffset(0);
  }, []);

  const handleSearchSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setDebouncedQuery(searchInput.trim());
      setOffset(0);
    },
    [searchInput]
  );

  const handleRetry = useCallback(() => {
    setReloadNonce((prev) => prev + 1);
  }, []);

  const selectedIds = useMemo(
    () => selectedCompare.map((item) => item.id),
    [selectedCompare]
  );

  const handleToggleCompare = useCallback((vehicle: VehicleSummary) => {
    setSelectedCompare((prev) => {
      const exists = prev.some((item) => item.id === vehicle.id);
      if (exists) {
        setCompareLimitHint(null);
        return prev.filter((item) => item.id !== vehicle.id);
      }
      if (prev.length >= MAX_COMPARE_SELECTION) {
        setCompareLimitHint(
          "You can compare up to 4 EVs at once. Remove one from the comparison tray to add another."
        );
        return prev;
      }
      setCompareLimitHint(null);
      return [...prev, vehicle];
    });
  }, []);

  const handleRemoveCompare = useCallback((vehicleId: number) => {
    setCompareLimitHint(null);
    setSelectedCompare((prev) => prev.filter((item) => item.id !== vehicleId));
  }, []);

  const handleClearCompare = useCallback(() => {
    setCompareLimitHint(null);
    setSelectedCompare([]);
  }, []);

  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + vehicles.length, total);
  const hasPreviousPage = offset > 0;
  const hasNextPage = offset + PAGE_SIZE < total;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      {/* Header Banner */}
      <section className="rounded-3xl border border-cyan-500/20 bg-gradient-to-br from-slate-900/90 via-[#081028] to-[#050816] p-6 shadow-xl sm:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-cyan-300">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>VoltPath Global EV Explorer • Strict Per-Spec Provenance</span>
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              Global Electric Vehicle Catalog
            </h1>
            <p className="max-w-3xl text-sm leading-relaxed text-slate-300 sm:text-base">
              Browse electric vehicles across all 8 mobility categories with source-cited
              specifications. Missing or unverified attributes remain{" "}
              <span className="font-semibold text-slate-100">Unknown</span> or{" "}
              <span className="font-semibold text-slate-100">Unavailable</span> — VoltPath
              never fabricates numbers.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-3 text-xs text-slate-300">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3">
              <span className="block text-[11px] uppercase tracking-wide text-slate-400">
                Matching Vehicles
              </span>
              <span className="text-lg font-bold text-cyan-300">
                {loading ? "—" : total}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Search & Multi-Facet Filter Bar */}
      <section
        aria-label="Filter electric vehicles"
        className="mt-6 space-y-5 rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5 sm:p-6"
      >
        {/* Search Input + Secondary Controls */}
        <form
          onSubmit={handleSearchSubmit}
          className="grid gap-4 md:grid-cols-2 lg:grid-cols-12"
        >
          <div className="lg:col-span-5">
            <label
              htmlFor="ev-search-input"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400"
            >
              Keyword Search
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="ev-search-input"
                type="search"
                aria-label="Search EVs"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search make, model, variant, or market..."
                className="w-full rounded-xl border border-slate-700/80 bg-[#050816] py-2.5 pl-10 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor="ev-market-select"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400"
            >
              Market / Country
            </label>
            <select
              id="ev-market-select"
              aria-label="Filter by Market / Country"
              value={marketCountry}
              onChange={(event) => {
                setMarketCountry(event.target.value);
                setOffset(0);
              }}
              className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
            >
              <option value="">All Markets</option>
              {facets.market_countries.map((country) => (
                <option key={country} value={country}>
                  {country}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor="ev-connector-select"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400"
            >
              Connector Type
            </label>
            <select
              id="ev-connector-select"
              aria-label="Filter by Connector Type"
              value={connector}
              onChange={(event) => {
                setConnector(event.target.value);
                setOffset(0);
              }}
              className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
            >
              <option value="">All Connectors</option>
              {facets.connectors.map((conn) => (
                <option key={conn} value={conn}>
                  {conn}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-1">
            <label
              htmlFor="ev-min-range-input"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400"
            >
              Min km
            </label>
            <input
              id="ev-min-range-input"
              type="number"
              min={0}
              step={10}
              inputMode="numeric"
              aria-label="Minimum claimed range in km"
              placeholder="e.g. 200"
              value={minRangeInput}
              onChange={(event) => {
                setMinRangeInput(event.target.value);
                setOffset(0);
              }}
              className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor="ev-sort-select"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-400"
            >
              Sort By
            </label>
            <select
              id="ev-sort-select"
              aria-label="Sort EVs"
              value={sortBy}
              onChange={(event) => {
                setSortBy(event.target.value as VehicleSortOption);
                setOffset(0);
              }}
              className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </form>

        {/* 8 Category Filter Pills */}
        <div className="flex flex-col gap-3 border-t border-slate-800/80 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Vehicle category filters">
            <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              Category:
            </span>
            <button
              type="button"
              aria-pressed={selectedCategory === ""}
              onClick={() => handleCategoryChange("")}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                selectedCategory === ""
                  ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                  : "border-slate-700 bg-slate-950/60 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
              }`}
            >
              All Categories
            </button>
            {ALL_VEHICLE_CATEGORIES.map((category) => {
              const active = selectedCategory === category.slug;
              return (
                <button
                  key={category.slug}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleCategoryChange(category.slug)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                      : "border-slate-700 bg-slate-950/60 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200"
                  }`}
                >
                  {category.label}
                </button>
              );
            })}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-400/60 hover:text-cyan-300"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Filters</span>
            </button>
          )}
        </div>
      </section>

      {/* Compare Limit Notice */}
      {compareLimitHint && (
        <div
          role="status"
          className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
        >
          <span>{compareLimitHint}</span>
          <button
            type="button"
            aria-label="Dismiss comparison limit notice"
            onClick={() => setCompareLimitHint(null)}
            className="rounded p-1 text-amber-200 hover:bg-amber-500/20"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Sticky Compare Selection Tray */}
      {selectedCompare.length > 0 && (
        <section
          aria-label="Comparison selection tray"
          className="sticky top-16 z-30 mt-5 rounded-2xl border border-cyan-500/40 bg-[#070d24]/95 p-4 shadow-2xl backdrop-blur-md"
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-cyan-300">
                <GitCompare className="h-4 w-4" aria-hidden="true" />
                Compare Queue ({selectedCompare.length}/{MAX_COMPARE_SELECTION}):
              </span>
              {selectedCompare.map((item) => (
                <span
                  key={item.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs font-medium text-slate-100"
                >
                  <span>{formatVehicleTitle(item)}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${formatVehicleTitle(item)} from comparison`}
                    onClick={() => handleRemoveCompare(item.id)}
                    className="rounded-full p-0.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-rose-300"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleClearCompare}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
              >
                Clear
              </button>

              {selectedCompare.length < 2 ? (
                <span className="text-xs font-medium text-amber-300">
                  Select at least 2 EVs to compare
                </span>
              ) : (
                <Link
                  href={`/vehicles/compare?ids=${selectedIds.join(",")}`}
                  className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-cyan-400"
                >
                  <span>Compare Selected ({selectedIds.length})</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Results Area */}
      <section className="mt-6" aria-live="polite">
        {loading && (
          <div
            data-testid="vehicles-loading-skeleton"
            className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3"
          >
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="h-72 animate-pulse rounded-2xl border border-slate-800/80 bg-slate-900/40 p-5"
              >
                <div className="h-5 w-28 rounded bg-slate-800" />
                <div className="mt-3 h-6 w-3/4 rounded bg-slate-800" />
                <div className="mt-6 grid grid-cols-2 gap-3">
                  <div className="h-10 rounded bg-slate-800/70" />
                  <div className="h-10 rounded bg-slate-800/70" />
                  <div className="h-10 rounded bg-slate-800/70" />
                  <div className="h-10 rounded bg-slate-800/70" />
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && errorMessage && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/40 bg-rose-950/30 p-6 text-slate-100"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0 text-rose-400"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-rose-200">
                    Unable to load EV catalog
                  </h2>
                  <p className="text-sm text-rose-100/80">{errorMessage}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex w-fit shrink-0 items-center gap-2 rounded-xl border border-rose-400/50 bg-rose-500/20 px-4 py-2 text-xs font-semibold text-rose-100 transition-colors hover:bg-rose-500/30"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            </div>
          </div>
        )}

        {!loading && !errorMessage && vehicles.length === 0 && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-10 text-center">
            <h2 className="text-lg font-semibold text-slate-100">
              No electric vehicles matched your filters
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
              Try broadening your search keywords, lowering the minimum range threshold, or
              switching back to all categories.
            </p>
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-5 inline-flex items-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/25"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Filters</span>
            </button>
          </div>
        )}

        {!loading && !errorMessage && vehicles.length > 0 && (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span>
                Showing {pageStart}–{pageEnd} of {total} verified EV catalog entries
              </span>
              <span>
                Specs marked <span className="text-slate-200">Unknown</span> or{" "}
                <span className="text-slate-200">Unavailable</span> are omitted by upstream
                sources
              </span>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {vehicles.map((vehicle) => {
                const isSelected = selectedIds.includes(vehicle.id);
                const categoryLabel =
                  VEHICLE_CATEGORY_LABELS[vehicle.category] ?? vehicle.category;

                const batteryText = formatSpecValue(
                  vehicle.battery_capacity_kwh,
                  "kWh"
                );
                const usableText = formatSpecValue(
                  vehicle.usable_battery_kwh,
                  "kWh"
                );
                const rangeText = formatSpecValue(vehicle.claimed_range_km, "km");
                const dcText = formatSpecValue(vehicle.max_dc_kw, "kW");
                const connectorsText = formatSpecValue(vehicle.supported_connectors);

                return (
                  <article
                    key={vehicle.id}
                    className={`flex flex-col justify-between rounded-2xl border bg-slate-900/55 p-5 transition-colors ${
                      isSelected
                        ? "border-cyan-400/70 bg-cyan-950/15"
                        : "border-slate-800/90 hover:border-cyan-500/40"
                    }`}
                  >
                    <div className="space-y-4">
                      <VehiclePhoto
                        make={vehicle.make}
                        model={vehicle.model}
                        imageUrl={vehicle.image_url}
                        imageSourceUrl={vehicle.image_source_url}
                        imageAttribution={vehicle.image_attribution}
                        imageLicense={vehicle.image_license}
                      />
                      {/* Card Top Meta */}
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                              {categoryLabel}
                            </span>
                            <span className="text-xs text-slate-400">
                              {formatSpecValue(vehicle.model_year)} •{" "}
                              {formatSpecValue(vehicle.market_country)}
                            </span>
                          </div>
                          <h2 className="mt-2 text-lg font-bold leading-snug text-white">
                            {vehicle.make} {vehicle.model}
                          </h2>
                          {vehicle.variant ? (
                            <p className="text-xs font-medium text-slate-300">
                              {vehicle.variant}
                            </p>
                          ) : (
                            <p className="text-xs italic text-slate-500">
                              Standard / Variant Unknown
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Key Technical Specs Grid */}
                      <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800/80 bg-[#050816]/75 p-3.5">
                        <div>
                          <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                            Battery
                          </dt>
                          <dd
                            className={renderSpecTextClass(
                              isSpecValueMissing(vehicle.battery_capacity_kwh)
                            )}
                          >
                            {batteryText}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                            Usable
                          </dt>
                          <dd
                            className={renderSpecTextClass(
                              isSpecValueMissing(vehicle.usable_battery_kwh)
                            )}
                          >
                            {usableText}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                            Claimed Range
                          </dt>
                          <dd
                            className={renderSpecTextClass(
                              isSpecValueMissing(vehicle.claimed_range_km)
                            )}
                          >
                            {rangeText}
                            {vehicle.range_test_cycle ? (
                              <span className="ml-1 text-[11px] font-normal text-slate-400">
                                ({vehicle.range_test_cycle})
                              </span>
                            ) : null}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                            Max DC
                          </dt>
                          <dd
                            className={renderSpecTextClass(
                              isSpecValueMissing(vehicle.max_dc_kw)
                            )}
                          >
                            {dcText}
                          </dd>
                        </div>
                        <div className="col-span-2 border-t border-slate-800/80 pt-2">
                          <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                            Connectors
                          </dt>
                          <dd
                            className={renderSpecTextClass(
                              isSpecValueMissing(vehicle.supported_connectors)
                            )}
                          >
                            {connectorsText}
                          </dd>
                        </div>
                      </dl>

                      {/* Provenance Summary Strip */}
                      <ProvenanceSummaryStrip summary={vehicle.provenance_summary} />

                      {/* Generic 3D Fallback Notice */}
                      {vehicle.is_generic_3d_fallback && (
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-950/80 px-2.5 py-1 text-[11px] text-slate-300">
                          <Box className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                          <span>
                            3D Model: Generic{" "}
                            {VEHICLE_CATEGORY_LABELS[vehicle.model_3d_category] ??
                              vehicle.model_3d_category}{" "}
                            fallback
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Card Footer Actions */}
                    <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-4">
                      <Link
                        href={`/vehicles/${vehicle.id}`}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
                      >
                        <span>View Specs &amp; Citations</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>

                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleToggleCompare(vehicle)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          isSelected
                            ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                            : "border-slate-700 bg-slate-950/70 text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200"
                        }`}
                      >
                        {isSelected ? (
                          <>
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Selected for Compare</span>
                          </>
                        ) : (
                          <>
                            <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Compare</span>
                          </>
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Pagination Controls */}
            {total > PAGE_SIZE && (
              <div className="mt-8 flex items-center justify-between border-t border-slate-800/80 pt-6">
                <button
                  type="button"
                  disabled={!hasPreviousPage}
                  onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-cyan-400/60 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="text-xs text-slate-400">
                  Page {Math.floor(offset / PAGE_SIZE) + 1} of{" "}
                  {Math.ceil(total / PAGE_SIZE)}
                </span>
                <button
                  type="button"
                  disabled={!hasNextPage}
                  onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-cyan-400/60 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
