"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Filter,
  Globe2,
  Handshake,
  Info,
  LogIn,
  Mail,
  MapPin,
  PlusCircle,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  createSdgCollaboration,
  createSdgPartner,
  deleteSdgCollaboration,
  fetchSdgCollaborations,
  fetchSdgPartnerDetail,
  fetchSdgPartners,
  updateSdgCollaborationStatus,
} from "@/lib/sdgApi";
import { ApiError } from "@/lib/vehiclesApi";
import {
  ALL_SDG_COLLABORATION_STATUSES,
  ALL_SDG_COLLABORATION_TYPES,
  ALL_SDG_FOCUS_AREAS,
  ALL_SDG_SECTORS,
  SDG_COLLABORATION_STATUS_LABELS,
  SDG_COLLABORATION_TYPE_LABELS,
  SDG_FOCUS_AREA_LABELS,
  SDG_SECTOR_LABELS,
  SDG_VERIFICATION_STATUS_LABELS,
  type SDGCollaborationItem,
  type SDGCollaborationStatus,
  type SDGCollaborationType,
  type SDGFacets,
  type SDGFocusArea,
  type SDGPartnerDetailItem,
  type SDGPartnerItem,
  type SDGSector,
  type SDGVerificationStatus,
} from "@/types/sdg";

const PAGE_LIMIT = 24;

const EMPTY_FACETS: SDGFacets = {
  sectors: [],
  sdg_focus_areas: [],
  countries: [],
  verification_statuses: [],
  collaboration_types: [],
  collaboration_statuses: [],
};

const VERIFICATION_BADGE_STYLES: Record<SDGVerificationStatus, string> = {
  verified: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  pending: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  rejected: "border-rose-500/40 bg-rose-500/15 text-rose-300",
};

const COLLAB_STATUS_BADGE_STYLES: Record<SDGCollaborationStatus, string> = {
  open: "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
  in_progress: "border-violet-500/40 bg-violet-500/15 text-violet-200",
  closed: "border-slate-600/70 bg-slate-800/80 text-slate-300",
};

function getSafeExternalUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}

function formatDateLabel(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function VerificationStatusBadge({ status }: { status: SDGVerificationStatus }) {
  const styles = VERIFICATION_BADGE_STYLES[status] ?? VERIFICATION_BADGE_STYLES.pending;
  const label = SDG_VERIFICATION_STATUS_LABELS[status] ?? status;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles}`}
    >
      {status === "verified" ? (
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
      ) : status === "rejected" ? (
        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
}

export default function SdgHubView() {
  const { user, token, isLoading: authLoading, isAuthenticated } = useAuth();

  // Shared filter state
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sectorFilter, setSectorFilter] = useState<SDGSector | "">("");
  const [focusFilter, setFocusFilter] = useState<SDGFocusArea | "">("");
  const [countryFilter, setCountryFilter] = useState("");
  const [collabStatusFilter, setCollabStatusFilter] = useState<
    SDGCollaborationStatus | ""
  >("");
  const [selectedPartnerId, setSelectedPartnerId] = useState<number | null>(null);

  // Directory & collaboration data state
  const [partners, setPartners] = useState<SDGPartnerItem[]>([]);
  const [partnersTotal, setPartnersTotal] = useState(0);
  const [facets, setFacets] = useState<SDGFacets>(EMPTY_FACETS);
  const [partnersLoading, setPartnersLoading] = useState(true);
  const [partnersError, setPartnersError] = useState<string | null>(null);
  const [partnersReloadNonce, setPartnersReloadNonce] = useState(0);

  const [collaborations, setCollaborations] = useState<SDGCollaborationItem[]>([]);
  const [collabsTotal, setCollabsTotal] = useState(0);
  const [collabsLoading, setCollabsLoading] = useState(true);
  const [collabsError, setCollabsError] = useState<string | null>(null);
  const [collabsReloadNonce, setCollabsReloadNonce] = useState(0);

  // Partner detail inspection state
  const [activePartnerDetail, setActivePartnerDetail] =
    useState<SDGPartnerDetailItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Session-created partner profiles for immediate linking in collaboration form
  const [sessionOwnedPartners, setSessionOwnedPartners] = useState<SDGPartnerItem[]>([]);

  // Feedback banner
  const [actionBanner, setActionBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Collaboration submission form state
  const [collabTitle, setCollabTitle] = useState("");
  const [collabSummary, setCollabSummary] = useState("");
  const [collabSector, setCollabSector] = useState<SDGSector>("university");
  const [collabFocusArea, setCollabFocusArea] =
    useState<SDGFocusArea>("open_telemetry_research");
  const [collabType, setCollabType] =
    useState<SDGCollaborationType>("research_data");
  const [collabRegion, setCollabRegion] = useState("India");
  const [collabEmail, setCollabEmail] = useState("");
  const [collabExternalUrl, setCollabExternalUrl] = useState("");
  const [collabPartnerId, setCollabPartnerId] = useState("");
  const [collabSubmitting, setCollabSubmitting] = useState(false);
  const [collabFormError, setCollabFormError] = useState<string | null>(null);

  // Partner organization registration form state (partner & admin only)
  const [partnerOrgName, setPartnerOrgName] = useState("");
  const [partnerSector, setPartnerSector] = useState<SDGSector>("charging_provider");
  const [partnerFocusArea, setPartnerFocusArea] =
    useState<SDGFocusArea>("charging_infrastructure");
  const [partnerCountry, setPartnerCountry] = useState("India");
  const [partnerCity, setPartnerCity] = useState("");
  const [partnerWebsiteUrl, setPartnerWebsiteUrl] = useState("");
  const [partnerEmail, setPartnerEmail] = useState("");
  const [partnerDescription, setPartnerDescription] = useState("");
  const [partnerSubmitting, setPartnerSubmitting] = useState(false);
  const [partnerFormError, setPartnerFormError] = useState<string | null>(null);

  // Row mutation busy tracking
  const [busyCollabId, setBusyCollabId] = useState<number | null>(null);

  const partnersRequestIdRef = useRef(0);
  const collabsRequestIdRef = useRef(0);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedQuery) {
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 150);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchInput, debouncedQuery]);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++partnersRequestIdRef.current;

    setPartnersLoading(true);
    setPartnersError(null);

    fetchSdgPartners(
      {
        q: debouncedQuery || undefined,
        sector: sectorFilter || undefined,
        sdg_focus_area: focusFilter || undefined,
        country: countryFilter || undefined,
        include_samples: true,
        limit: PAGE_LIMIT,
        offset: 0,
      },
      controller.signal
    )
      .then((res) => {
        if (controller.signal.aborted || requestId !== partnersRequestIdRef.current) {
          return;
        }
        setPartners(res.items);
        setPartnersTotal(res.total);
        if (res.available_facets) {
          setFacets(res.available_facets);
        }
        setPartnersLoading(false);
      })
      .catch((err: unknown) => {
        if (
          controller.signal.aborted ||
          requestId !== partnersRequestIdRef.current ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }
        setPartnersError(
          extractErrorMessage(err, "Unable to load the SDG 17 partner directory.")
        );
        setPartnersLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [debouncedQuery, sectorFilter, focusFilter, countryFilter, partnersReloadNonce]);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++collabsRequestIdRef.current;

    setCollabsLoading(true);
    setCollabsError(null);

    fetchSdgCollaborations(
      {
        q: debouncedQuery || undefined,
        sector: sectorFilter || undefined,
        sdg_focus_area: focusFilter || undefined,
        status: collabStatusFilter || undefined,
        partner_id: selectedPartnerId ?? undefined,
        include_samples: true,
        limit: PAGE_LIMIT,
        offset: 0,
      },
      controller.signal
    )
      .then((res) => {
        if (controller.signal.aborted || requestId !== collabsRequestIdRef.current) {
          return;
        }
        setCollaborations(res.items);
        setCollabsTotal(res.total);
        setCollabsLoading(false);
      })
      .catch((err: unknown) => {
        if (
          controller.signal.aborted ||
          requestId !== collabsRequestIdRef.current ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }
        setCollabsError(
          extractErrorMessage(
            err,
            "Unable to load SDG 17 collaboration initiatives."
          )
        );
        setCollabsLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [
    debouncedQuery,
    sectorFilter,
    focusFilter,
    collabStatusFilter,
    selectedPartnerId,
    collabsReloadNonce,
  ]);

  const countryOptions = useMemo(() => {
    const unique = new Set<string>(facets.countries);
    if (countryFilter) {
      unique.add(countryFilter);
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [facets.countries, countryFilter]);

  const linkablePartners = useMemo(() => {
    if (!user) {
      return [];
    }
    const merged = new Map<number, SDGPartnerItem>();
    for (const item of partners) {
      merged.set(item.id, item);
    }
    for (const item of sessionOwnedPartners) {
      merged.set(item.id, item);
    }
    return Array.from(merged.values()).filter(
      (item) => user.role === "admin" || item.owner_user_id === user.id
    );
  }, [partners, sessionOwnedPartners, user]);

  const selectedPartnerFilterName = useMemo(() => {
    if (selectedPartnerId === null) {
      return null;
    }
    const found =
      partners.find((item) => item.id === selectedPartnerId) ??
      sessionOwnedPartners.find((item) => item.id === selectedPartnerId);
    return found ? found.organization_name : `Partner #${selectedPartnerId}`;
  }, [partners, sessionOwnedPartners, selectedPartnerId]);

  const hasActiveFilters = Boolean(
    searchInput.trim() ||
      sectorFilter ||
      focusFilter ||
      countryFilter ||
      collabStatusFilter ||
      selectedPartnerId !== null
  );

  const handleResetFilters = () => {
    setSearchInput("");
    setDebouncedQuery("");
    setSectorFilter("");
    setFocusFilter("");
    setCountryFilter("");
    setCollabStatusFilter("");
    setSelectedPartnerId(null);
  };

  const handleInspectPartnerDetail = async (partnerId: number) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const detail = await fetchSdgPartnerDetail(partnerId);
      setActivePartnerDetail(detail);
    } catch (err: unknown) {
      setDetailError(
        extractErrorMessage(err, "Unable to load partner profile details.")
      );
    } finally {
      setDetailLoading(false);
    }
  };

  const handlePublishCollaboration = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) {
      return;
    }

    setCollabFormError(null);
    setActionBanner(null);

    const trimmedTitle = collabTitle.trim();
    const trimmedSummary = collabSummary.trim();
    const trimmedRegion = collabRegion.trim() || "India";
    const trimmedUrl = collabExternalUrl.trim();

    if (!trimmedTitle) {
      setCollabFormError("Initiative title is required.");
      return;
    }
    if (!trimmedSummary) {
      setCollabFormError("Summary and collaboration goals are required.");
      return;
    }
    if (trimmedUrl && !getSafeExternalUrl(trimmedUrl)) {
      setCollabFormError("Reference URL must start with http:// or https://.");
      return;
    }

    const parsedPartnerId = collabPartnerId ? Number(collabPartnerId) : null;

    setCollabSubmitting(true);
    try {
      const created = await createSdgCollaboration(token, {
        partner_id:
          parsedPartnerId && Number.isInteger(parsedPartnerId) && parsedPartnerId > 0
            ? parsedPartnerId
            : null,
        title: trimmedTitle,
        summary: trimmedSummary,
        sector: collabSector,
        sdg_focus_area: collabFocusArea,
        collaboration_type: collabType,
        region_focus: trimmedRegion,
        status: "open",
        contact_email: collabEmail.trim() || null,
        external_url: trimmedUrl || null,
      });

      setCollabTitle("");
      setCollabSummary("");
      setCollabRegion("India");
      setCollabEmail("");
      setCollabExternalUrl("");
      setCollabPartnerId("");
      setCollaborations((prev) => [created, ...prev]);
      setCollabsTotal((prev) => prev + 1);
      setCollabsReloadNonce((prev) => prev + 1);
      if (created.partner_id) {
        setPartnersReloadNonce((prev) => prev + 1);
      }
      setActionBanner({
        type: "success",
        text: `Published SDG 17 collaboration request "${created.title}".`,
      });
    } catch (err: unknown) {
      const message = extractErrorMessage(
        err,
        "Unable to publish collaboration request."
      );
      setCollabFormError(message);
      setActionBanner({ type: "error", text: message });
    } finally {
      setCollabSubmitting(false);
    }
  };

  const handleRegisterPartner = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) {
      return;
    }

    setPartnerFormError(null);
    setActionBanner(null);

    const trimmedOrg = partnerOrgName.trim();
    const trimmedCountry = partnerCountry.trim() || "India";
    const trimmedDescription = partnerDescription.trim();
    const trimmedWebsite = partnerWebsiteUrl.trim();

    if (!trimmedOrg) {
      setPartnerFormError("Organization name is required.");
      return;
    }
    if (!trimmedDescription) {
      setPartnerFormError("Organization description is required.");
      return;
    }
    if (trimmedWebsite && !getSafeExternalUrl(trimmedWebsite)) {
      setPartnerFormError("Website URL must start with http:// or https://.");
      return;
    }

    setPartnerSubmitting(true);
    try {
      const created = await createSdgPartner(token, {
        organization_name: trimmedOrg,
        sector: partnerSector,
        sdg_focus_area: partnerFocusArea,
        country: trimmedCountry,
        city: partnerCity.trim() || null,
        website_url: trimmedWebsite || null,
        contact_email: partnerEmail.trim() || null,
        description: trimmedDescription,
      });

      setPartnerOrgName("");
      setPartnerCity("");
      setPartnerWebsiteUrl("");
      setPartnerEmail("");
      setPartnerDescription("");
      setSessionOwnedPartners((prev) => [created, ...prev]);
      setPartners((prev) => [created, ...prev]);
      setPartnersTotal((prev) => prev + 1);
      setPartnersReloadNonce((prev) => prev + 1);
      setActionBanner({
        type: "success",
        text: `Submitted partner profile "${created.organization_name}". Status is Pending Admin Verification until reviewed.`,
      });
    } catch (err: unknown) {
      const message = extractErrorMessage(
        err,
        "Unable to register partner organization profile."
      );
      setPartnerFormError(message);
      setActionBanner({ type: "error", text: message });
    } finally {
      setPartnerSubmitting(false);
    }
  };

  const handleCollabStatusChange = async (
    collabId: number,
    nextStatus: SDGCollaborationStatus
  ) => {
    if (!token) {
      return;
    }
    setBusyCollabId(collabId);
    setActionBanner(null);
    try {
      const updated = await updateSdgCollaborationStatus(token, collabId, nextStatus);
      setCollaborations((prev) =>
        prev.map((item) => (item.id === collabId ? updated : item))
      );
      setActionBanner({
        type: "success",
        text: `Updated "${updated.title}" status to ${SDG_COLLABORATION_STATUS_LABELS[updated.status]}.`,
      });
    } catch (err: unknown) {
      setActionBanner({
        type: "error",
        text: extractErrorMessage(err, "Unable to update collaboration status."),
      });
    } finally {
      setBusyCollabId(null);
    }
  };

  const handleDeleteCollaboration = async (collab: SDGCollaborationItem) => {
    if (!token) {
      return;
    }
    setBusyCollabId(collab.id);
    setActionBanner(null);
    try {
      await deleteSdgCollaboration(token, collab.id);
      setCollaborations((prev) => prev.filter((item) => item.id !== collab.id));
      setCollabsTotal((prev) => Math.max(0, prev - 1));
      setCollabsReloadNonce((prev) => prev + 1);
      if (collab.partner_id) {
        setPartnersReloadNonce((prev) => prev + 1);
      }
      setActionBanner({
        type: "success",
        text: `Removed collaboration initiative "${collab.title}".`,
      });
    } catch (err: unknown) {
      setActionBanner({
        type: "error",
        text: extractErrorMessage(err, "Unable to delete collaboration initiative."),
      });
    } finally {
      setBusyCollabId(null);
    }
  };

  const canRegisterPartner =
    Boolean(user) && (user?.role === "partner" || user?.role === "admin");

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-cyan-500/25 bg-gradient-to-br from-[#071127] via-[#091632] to-[#050816] p-6 shadow-2xl sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-3xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-cyan-200">
              <Handshake className="h-3.5 w-3.5" aria-hidden="true" />
              <span>UN SDG 17 · Partnerships for the Goals</span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-50 sm:text-4xl">
              VoltPath SDG 17 Collaboration Hub
            </h1>
            <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
              An open cross-sector directory connecting EV manufacturers, charging
              providers, universities, research institutes, renewable energy
              organizations, policy NGOs, and fleet operators to advance clean
              electric mobility and transparent energy telemetry.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/70 px-3 py-1">
                <Building2 className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
                <span>{partnersTotal} Partners</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/70 px-3 py-1">
                <Sparkles className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                <span>{collabsTotal} Collaboration Initiatives</span>
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col">
            {isAuthenticated && user ? (
              <div className="rounded-2xl border border-slate-700/80 bg-slate-900/80 px-4 py-3 text-sm">
                <p className="font-semibold text-slate-100">{user.full_name}</p>
                <p className="text-xs text-cyan-300">
                  Signed in as <span className="uppercase">{user.role}</span>
                </p>
              </div>
            ) : (
              <>
                <Link
                  href="/auth?next=/sdg-hub"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-300"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Sign In to Collaborate</span>
                </Link>
                <Link
                  href="/register?mode=register&next=/sdg-hub"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900/80 px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:border-cyan-400/50 hover:text-cyan-200"
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  <span>Create Partner / User Account</span>
                </Link>
              </>
            )}
          </div>
        </div>

        <div className="mt-6 flex items-start gap-2.5 rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-100">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <p>
            <strong>Demo Data &amp; Transparency Notice:</strong> Entries marked{" "}
            <span className="font-semibold">Sample Directory Profile</span>,{" "}
            <span className="font-semibold">Demo Data</span>, or{" "}
            <span className="font-semibold">Sample Initiative</span> are
            illustrative examples only—not confirmed VoltPath partnerships or
            commercial advertisements. Newly submitted organization profiles start
            as <span className="font-semibold">Pending Admin Verification</span>{" "}
            until reviewed by a VoltPath administrator.
          </p>
        </div>
      </section>

      {actionBanner && (
        <div
          role={actionBanner.type === "error" ? "alert" : "status"}
          className={`flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${
            actionBanner.type === "error"
              ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
              : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
          }`}
        >
          <div className="flex items-start gap-2.5">
            {actionBanner.type === "error" ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{actionBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            aria-label="Dismiss notification"
            className="rounded-lg p-1 text-current/70 hover:bg-white/10 hover:text-current"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Multi-Facet Filter Bar */}
      <section
        aria-label="SDG 17 Directory Filters"
        className="rounded-2xl border border-slate-800/90 bg-slate-900/55 p-4 sm:p-5"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Filter className="h-4 w-4 text-cyan-300" aria-hidden="true" />
            <span>Filter Partner Directory &amp; Collaboration Initiatives</span>
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-400/50 hover:text-cyan-200"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Filters</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="sdg-search-input"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Keyword Search
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="sdg-search-input"
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search org, city, topic..."
                className="w-full rounded-xl border border-slate-700/80 bg-[#050816] py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="sdg-sector-filter"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Sector
            </label>
            <select
              id="sdg-sector-filter"
              value={sectorFilter}
              onChange={(event) =>
                setSectorFilter(event.target.value as SDGSector | "")
              }
              className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
            >
              <option value="">All Sectors</option>
              {ALL_SDG_SECTORS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="sdg-focus-filter"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              SDG 17 Focus Area
            </label>
            <select
              id="sdg-focus-filter"
              value={focusFilter}
              onChange={(event) =>
                setFocusFilter(event.target.value as SDGFocusArea | "")
              }
              className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
            >
              <option value="">All Focus Areas</option>
              {ALL_SDG_FOCUS_AREAS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="sdg-country-filter"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Country
            </label>
            <select
              id="sdg-country-filter"
              value={countryFilter}
              onChange={(event) => setCountryFilter(event.target.value)}
              className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
            >
              <option value="">All Countries</option>
              {countryOptions.map((countryName) => (
                <option key={countryName} value={countryName}>
                  {countryName}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Partner Directory Grid */}
      <section aria-labelledby="partner-directory-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="partner-directory-heading"
              className="text-xl font-bold text-slate-50"
            >
              SDG 17 Partner Directory
            </h2>
            <p className="text-xs text-slate-400">
              Showing {partners.length} of {partnersTotal} partner organization
              profiles{partnersLoading && partners.length > 0 ? " · Updating..." : ""}
            </p>
          </div>
        </div>

        {partnersError ? (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200"
          >
            {partnersError}
          </div>
        ) : partnersLoading && partners.length === 0 ? (
          <div
            role="status"
            aria-busy="true"
            className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3"
          >
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-56 animate-pulse rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5"
              />
            ))}
            <span className="sr-only">Loading SDG 17 partners...</span>
          </div>
        ) : partners.length === 0 ? (
          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/40 p-8 text-center">
            <p className="text-sm font-medium text-slate-200">
              No SDG 17 partner profiles matched your current filters.
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Try clearing your sector, focus area, or country filter to explore all
              listed organizations.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {partners.map((partner) => {
              const safeWebsite = getSafeExternalUrl(partner.website_url);
              const locationLabel = partner.city
                ? `${partner.city}, ${partner.country}`
                : partner.country;

              return (
                <article
                  key={partner.id}
                  data-testid={`partner-card-${partner.id}`}
                  className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5 transition-colors hover:border-cyan-500/40"
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {partner.is_seed_sample && (
                        <>
                          <span className="inline-flex items-center gap-1 rounded-full border border-indigo-400/40 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-200">
                            Sample Directory Profile
                          </span>
                          <span className="inline-flex items-center rounded-full border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                            Demo Data
                          </span>
                        </>
                      )}
                      <VerificationStatusBadge status={partner.verification_status} />
                    </div>

                    <div>
                      <h3 className="text-base font-bold text-slate-50">
                        {partner.organization_name}
                      </h3>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-400">
                        <MapPin className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
                        <span>{locationLabel}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <span className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-medium text-cyan-200">
                        {SDG_SECTOR_LABELS[partner.sector]}
                      </span>
                      <span className="rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-[11px] font-medium text-slate-200">
                        {SDG_FOCUS_AREA_LABELS[partner.sdg_focus_area]}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-300">
                      {partner.description}
                    </p>
                  </div>

                  <div className="mt-4 space-y-2.5 border-t border-slate-800/80 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                      <span>
                        {partner.collaboration_count}{" "}
                        {partner.collaboration_count === 1
                          ? "linked initiative"
                          : "linked initiatives"}
                      </span>
                      {safeWebsite && (
                        <span className="inline-flex items-center gap-1.5">
                          <a
                            href={safeWebsite}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-cyan-300 hover:text-cyan-200"
                          >
                            <span>Website</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                          {partner.is_seed_sample && (
                            <span className="text-[10px] text-amber-200/90">(Demo Link)</span>
                          )}
                        </span>
                      )}
                    </div>

                    {partner.contact_email && (
                      <p className="flex items-center gap-1.5 text-xs text-slate-400">
                        <Mail className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                        <span className="truncate">{partner.contact_email}</span>
                      </p>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedPartnerId(partner.id)}
                        className="rounded-lg border border-slate-700/80 bg-slate-800/70 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-400/50 hover:text-cyan-200"
                      >
                        Filter Initiatives
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInspectPartnerDetail(partner.id)}
                        className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20"
                      >
                        View Profile Details
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Optional Partner Detail Drawer / Card */}
        {(detailLoading || detailError || activePartnerDetail) && (
          <div
            aria-label="Partner detail panel"
            className="rounded-2xl border border-cyan-500/35 bg-[#071127] p-5"
          >
            {detailLoading ? (
              <p className="text-sm text-slate-300">Loading partner details...</p>
            ) : detailError ? (
              <div className="flex items-center justify-between gap-3 text-sm text-rose-200">
                <span>{detailError}</span>
                <button
                  type="button"
                  onClick={() => setDetailError(null)}
                  className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-xs"
                >
                  Close
                </button>
              </div>
            ) : (
              activePartnerDetail && (
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-bold text-slate-50">
                          {activePartnerDetail.organization_name}
                        </h3>
                        {activePartnerDetail.is_seed_sample && (
                          <span className="rounded-full border border-indigo-400/40 bg-indigo-500/15 px-2 py-0.5 text-[11px] font-semibold text-indigo-200">
                            Sample Directory Profile
                          </span>
                        )}
                        <VerificationStatusBadge
                          status={activePartnerDetail.verification_status}
                        />
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        Joined {formatDateLabel(activePartnerDetail.created_at)} ·{" "}
                        {activePartnerDetail.city
                          ? `${activePartnerDetail.city}, ${activePartnerDetail.country}`
                          : activePartnerDetail.country}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActivePartnerDetail(null)}
                      aria-label="Close partner detail panel"
                      className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <p className="text-sm text-slate-300">
                    {activePartnerDetail.description}
                  </p>

                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-cyan-300">
                      Linked Collaboration Initiatives (
                      {activePartnerDetail.collaborations.length})
                    </h4>
                    {activePartnerDetail.collaborations.length === 0 ? (
                      <p className="mt-1 text-xs text-slate-400">
                        No linked initiatives posted yet for this partner.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {activePartnerDetail.collaborations.map((item) => (
                          <li
                            key={item.id}
                            className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-slate-100">
                                {item.title}
                              </span>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${COLLAB_STATUS_BADGE_STYLES[item.status]}`}
                              >
                                {SDG_COLLABORATION_STATUS_LABELS[item.status]}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-300">{item.summary}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )
            )}
          </div>
        )}
      </section>

      {/* Open Collaboration Initiatives & Research Requests Section */}
      <section aria-labelledby="collaborations-board-heading" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2
              id="collaborations-board-heading"
              className="text-xl font-bold text-slate-50"
            >
              Open Collaboration Initiatives &amp; Research Requests
            </h2>
            <p className="text-xs text-slate-400">
              Showing {collaborations.length} of {collabsTotal} initiatives
              {collabsLoading && collaborations.length > 0 ? " · Updating..." : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {selectedPartnerFilterName && (
              <button
                type="button"
                onClick={() => setSelectedPartnerId(null)}
                className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-3 py-1 text-xs font-medium text-cyan-200"
              >
                <span>Partner: {selectedPartnerFilterName}</span>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

            <div className="flex items-center gap-2">
              <label
                htmlFor="collab-status-filter"
                className="text-xs font-medium text-slate-300"
              >
                Initiative Status
              </label>
              <select
                id="collab-status-filter"
                value={collabStatusFilter}
                onChange={(event) =>
                  setCollabStatusFilter(
                    event.target.value as SDGCollaborationStatus | ""
                  )
                }
                className="rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-1.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                <option value="">All Statuses</option>
                {ALL_SDG_COLLABORATION_STATUSES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {collabsError ? (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200"
          >
            {collabsError}
          </div>
        ) : collabsLoading && collaborations.length === 0 ? (
          <div
            role="status"
            aria-busy="true"
            className="grid grid-cols-1 gap-4 lg:grid-cols-2"
          >
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="h-44 animate-pulse rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5"
              />
            ))}
            <span className="sr-only">Loading collaboration initiatives...</span>
          </div>
        ) : collaborations.length === 0 ? (
          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/40 p-8 text-center">
            <p className="text-sm font-medium text-slate-200">
              No collaboration initiatives matched your current filters.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {collaborations.map((collab) => {
              const safeExternalUrl = getSafeExternalUrl(collab.external_url);
              const canMutate =
                Boolean(user) &&
                (user?.role === "admin" || collab.created_by_user_id === user?.id);
              const isBusy = busyCollabId === collab.id;

              return (
                <article
                  key={collab.id}
                  data-testid={`collab-card-${collab.id}`}
                  className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5"
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {collab.is_seed_sample && (
                          <>
                            <span className="rounded-full border border-indigo-400/40 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-200">
                              Sample Initiative
                            </span>
                            <span className="rounded-full border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                              Demo Data
                            </span>
                          </>
                        )}
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${COLLAB_STATUS_BADGE_STYLES[collab.status]}`}
                        >
                          {SDG_COLLABORATION_STATUS_LABELS[collab.status]}
                        </span>
                      </div>
                      <span className="text-xs text-slate-400">
                        {formatDateLabel(collab.created_at)}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-base font-bold text-slate-50">
                        {collab.title}
                      </h3>
                      {collab.partner_organization_name && (
                        <p className="mt-0.5 text-xs font-medium text-cyan-300">
                          Partner: {collab.partner_organization_name}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <span className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-medium text-cyan-200">
                        {SDG_SECTOR_LABELS[collab.sector]}
                      </span>
                      <span className="rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-0.5 text-[11px] font-medium text-slate-200">
                        {SDG_FOCUS_AREA_LABELS[collab.sdg_focus_area]}
                      </span>
                      <span className="rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                        {SDG_COLLABORATION_TYPE_LABELS[collab.collaboration_type]}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-300">
                      {collab.summary}
                    </p>
                  </div>

                  <div className="mt-4 space-y-3 border-t border-slate-800/80 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1.5">
                        <Globe2 className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
                        <span>Region: {collab.region_focus}</span>
                      </span>

                      <div className="flex flex-wrap items-center gap-3">
                        {collab.contact_email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{collab.contact_email}</span>
                          </span>
                        )}
                        {safeExternalUrl && (
                          <a
                            href={safeExternalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-cyan-300 hover:text-cyan-200"
                          >
                            <span>Reference Link</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>

                    {canMutate && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#050816]/80 px-3 py-2">
                        <div className="flex items-center gap-2">
                          <label
                            htmlFor={`collab-status-${collab.id}`}
                            className="text-xs font-medium text-slate-300"
                          >
                            Update Status
                          </label>
                          <select
                            id={`collab-status-${collab.id}`}
                            value={collab.status}
                            disabled={isBusy}
                            onChange={(event) =>
                              handleCollabStatusChange(
                                collab.id,
                                event.target.value as SDGCollaborationStatus
                              )
                            }
                            className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none disabled:opacity-60"
                          >
                            {ALL_SDG_COLLABORATION_STATUSES.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDeleteCollaboration(collab)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/20 disabled:opacity-60"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Role-Aware Submission Panels */}
      <section aria-labelledby="sdg-submissions-heading" className="space-y-4">
        <div>
          <h2
            id="sdg-submissions-heading"
            className="text-xl font-bold text-slate-50"
          >
            Contribute to the VoltPath SDG 17 Network
          </h2>
          <p className="text-xs text-slate-400">
            Anyone can browse partners and requests publicly. Authenticated
            accounts can publish initiatives, and verified partner or admin
            accounts can register organization profiles.
          </p>
        </div>

        {authLoading ? (
          <div
            role="status"
            aria-busy="true"
            className="h-32 animate-pulse rounded-2xl border border-slate-800/80 bg-slate-900/50 p-6"
          >
            <span className="sr-only">Checking VoltPath account permissions...</span>
          </div>
        ) : !isAuthenticated || !user ? (
          <div className="rounded-3xl border border-cyan-500/30 bg-slate-900/70 p-6 sm:p-8">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-2xl space-y-2">
                <h3 className="text-lg font-bold text-slate-50">
                  Sign in to Publish Initiatives or Register a Partner Profile
                </h3>
                <p className="text-sm leading-relaxed text-slate-300">
                  Public visitors can browse and filter the entire VoltPath SDG 17
                  directory without an account. Sign in to publish collaboration
                  requests or register an organization profile with a{" "}
                  <span className="font-semibold text-cyan-200">partner</span>{" "}
                  account.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link
                  href="/auth?next=/sdg-hub"
                  className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-300"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Sign In</span>
                </Link>
                <Link
                  href="/register?mode=register&next=/sdg-hub"
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#050816] px-4 py-2.5 text-sm font-semibold text-slate-100 transition-colors hover:border-cyan-400/50 hover:text-cyan-200"
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  <span>Register Account</span>
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Publish Collaboration Request Form (user, partner, admin) */}
            <form
              id="publish-collaboration"
              onSubmit={handlePublishCollaboration}
              className="space-y-4 rounded-3xl border border-slate-800/90 bg-slate-900/65 p-6"
            >
              <div className="flex items-start gap-3">
                <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-2 text-cyan-300">
                  <PlusCircle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-50">
                    Publish Collaboration Request
                  </h3>
                  <p className="text-xs text-slate-400">
                    Available for EV drivers, researchers, partners, and admins.
                  </p>
                </div>
              </div>

              {collabFormError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
                >
                  {collabFormError}
                </div>
              )}

              <div>
                <label
                  htmlFor="collab-title"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Initiative Title
                </label>
                <input
                  id="collab-title"
                  type="text"
                  required
                  value={collabTitle}
                  onChange={(event) => setCollabTitle(event.target.value)}
                  placeholder="e.g., Open Highway Telemetry Benchmark for 2W/3W"
                  className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="collab-summary"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Summary &amp; Goals
                </label>
                <textarea
                  id="collab-summary"
                  required
                  rows={3}
                  value={collabSummary}
                  onChange={(event) => setCollabSummary(event.target.value)}
                  placeholder="Describe the research or deployment collaboration need, expected outcomes, and partner roles..."
                  className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="collab-sector"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Target Sector
                  </label>
                  <select
                    id="collab-sector"
                    value={collabSector}
                    onChange={(event) =>
                      setCollabSector(event.target.value as SDGSector)
                    }
                    className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                  >
                    {ALL_SDG_SECTORS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="collab-focus-area"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    SDG 17 Focus Area
                  </label>
                  <select
                    id="collab-focus-area"
                    value={collabFocusArea}
                    onChange={(event) =>
                      setCollabFocusArea(event.target.value as SDGFocusArea)
                    }
                    className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                  >
                    {ALL_SDG_FOCUS_AREAS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="collab-type"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Collaboration Type
                  </label>
                  <select
                    id="collab-type"
                    value={collabType}
                    onChange={(event) =>
                      setCollabType(event.target.value as SDGCollaborationType)
                    }
                    className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                  >
                    {ALL_SDG_COLLABORATION_TYPES.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="collab-region"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Region Focus
                  </label>
                  <input
                    id="collab-region"
                    type="text"
                    required
                    value={collabRegion}
                    onChange={(event) => setCollabRegion(event.target.value)}
                    placeholder="India"
                    className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="collab-email"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Contact Email (optional)
                  </label>
                  <input
                    id="collab-email"
                    type="email"
                    value={collabEmail}
                    onChange={(event) => setCollabEmail(event.target.value)}
                    placeholder="team@organization.org"
                    className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="collab-external-url"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Reference URL (optional)
                  </label>
                  <input
                    id="collab-external-url"
                    type="url"
                    value={collabExternalUrl}
                    onChange={(event) => setCollabExternalUrl(event.target.value)}
                    placeholder="https://example.org/proposal"
                    className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="collab-partner-id"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  Linked Partner Profile (optional)
                </label>
                <select
                  id="collab-partner-id"
                  value={collabPartnerId}
                  onChange={(event) => setCollabPartnerId(event.target.value)}
                  className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                >
                  <option value="">None (Independent collaboration request)</option>
                  {linkablePartners.map((partner) => (
                    <option key={partner.id} value={String(partner.id)}>
                      {partner.organization_name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={collabSubmitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-300 disabled:opacity-60"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>
                  {collabSubmitting
                    ? "Publishing Initiative..."
                    : "Publish Collaboration Request"}
                </span>
              </button>
            </form>

            {/* Partner Organization Registration (partner/admin) or Role Guidance (user) */}
            {canRegisterPartner ? (
              <form
                id="register-partner"
                onSubmit={handleRegisterPartner}
                className="space-y-4 rounded-3xl border border-slate-800/90 bg-slate-900/65 p-6"
              >
                <div className="flex items-start gap-3">
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2 text-emerald-300">
                    <Building2 className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-slate-50">
                      Register Partner Organization Profile
                    </h3>
                    <p className="text-xs text-slate-400">
                      Submit your organization to the VoltPath SDG 17 directory.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                  New partner organization profiles start as{" "}
                  <strong>Pending Admin Verification</strong> (<code>pending</code>)
                  until reviewed by a VoltPath platform administrator.
                </div>

                {partnerFormError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
                  >
                    {partnerFormError}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="partner-org-name"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Organization Name
                  </label>
                  <input
                    id="partner-org-name"
                    type="text"
                    required
                    value={partnerOrgName}
                    onChange={(event) => setPartnerOrgName(event.target.value)}
                    placeholder="e.g., GreenGrid EV Research Consortium"
                    className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="partner-sector"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Organization Sector
                    </label>
                    <select
                      id="partner-sector"
                      value={partnerSector}
                      onChange={(event) =>
                        setPartnerSector(event.target.value as SDGSector)
                      }
                      className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                    >
                      {ALL_SDG_SECTORS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="partner-focus-area"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Primary SDG 17 Focus Area
                    </label>
                    <select
                      id="partner-focus-area"
                      value={partnerFocusArea}
                      onChange={(event) =>
                        setPartnerFocusArea(event.target.value as SDGFocusArea)
                      }
                      className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                    >
                      {ALL_SDG_FOCUS_AREAS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="partner-country"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Country
                    </label>
                    <input
                      id="partner-country"
                      type="text"
                      required
                      value={partnerCountry}
                      onChange={(event) => setPartnerCountry(event.target.value)}
                      placeholder="India"
                      className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="partner-city"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      City (optional)
                    </label>
                    <input
                      id="partner-city"
                      type="text"
                      value={partnerCity}
                      onChange={(event) => setPartnerCity(event.target.value)}
                      placeholder="Bengaluru"
                      className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="partner-website-url"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Website URL (optional)
                    </label>
                    <input
                      id="partner-website-url"
                      type="url"
                      value={partnerWebsiteUrl}
                      onChange={(event) => setPartnerWebsiteUrl(event.target.value)}
                      placeholder="https://example.org"
                      className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="partner-contact-email"
                      className="mb-1 block text-xs font-medium text-slate-300"
                    >
                      Contact Email (optional)
                    </label>
                    <input
                      id="partner-contact-email"
                      type="email"
                      value={partnerEmail}
                      onChange={(event) => setPartnerEmail(event.target.value)}
                      placeholder="partnerships@organization.org"
                      className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="partner-description"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Organization Description
                  </label>
                  <textarea
                    id="partner-description"
                    required
                    rows={3}
                    value={partnerDescription}
                    onChange={(event) => setPartnerDescription(event.target.value)}
                    placeholder="Summarize your organization's EV, charging, renewable energy, or academic research focus..."
                    className="w-full rounded-xl border border-slate-700/80 bg-[#050816] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={partnerSubmitting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-300 disabled:opacity-60"
                >
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {partnerSubmitting
                      ? "Submitting Partner Profile..."
                      : "Register Partner Profile"}
                  </span>
                </button>
              </form>
            ) : (
              <div className="flex flex-col justify-between rounded-3xl border border-slate-800/90 bg-slate-900/50 p-6">
                <div className="space-y-3">
                  <div className="inline-flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200">
                    <Building2 className="h-4 w-4" aria-hidden="true" />
                    <span>Partner Organization Directory Profile</span>
                  </div>
                  <h3 className="text-lg font-bold text-slate-50">
                    Partner Account Required for Organization Profiles
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-300">
                    You are currently signed in with a standard{" "}
                    <span className="font-semibold text-cyan-200">user</span>{" "}
                    account. Organization directory profiles require a{" "}
                    <span className="font-semibold text-cyan-200">partner</span>{" "}
                    account, while regular users can submit collaboration requests
                    directly using the form on this page.
                  </p>
                </div>

                <div className="mt-6 rounded-2xl border border-slate-800 bg-[#050816]/80 p-4 text-xs text-slate-300">
                  Representing a university, charging operator, EV manufacturer, or
                  renewable energy team? Register a{" "}
                  <Link
                    href="/register?mode=register&next=/sdg-hub"
                    className="font-semibold text-cyan-300 underline-offset-2 hover:underline"
                  >
                    VoltPath Partner account
                  </Link>{" "}
                  to list your organization profile.
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
