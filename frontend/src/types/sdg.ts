export type SDGSector =
  | "ev_manufacturer"
  | "charging_provider"
  | "university"
  | "research_institute"
  | "renewable_energy"
  | "policy_ngo"
  | "fleet_operator";

export type SDGFocusArea =
  | "clean_energy_grid"
  | "charging_infrastructure"
  | "open_telemetry_research"
  | "battery_lifecycle"
  | "fleet_electrification"
  | "policy_standards";

export type SDGVerificationStatus = "pending" | "verified" | "rejected";

export type SDGCollaborationType =
  | "research_data"
  | "pilot_deployment"
  | "charging_corridor"
  | "curriculum_training"
  | "renewable_integration"
  | "policy_working_group";

export type SDGCollaborationStatus = "open" | "in_progress" | "closed";

export interface SDGOption<T extends string> {
  value: T;
  label: string;
}

export const SDG_SECTOR_LABELS: Record<SDGSector, string> = {
  ev_manufacturer: "EV Manufacturer",
  charging_provider: "Charging Provider",
  university: "University",
  research_institute: "Research Institute",
  renewable_energy: "Renewable Energy",
  policy_ngo: "Policy & NGO",
  fleet_operator: "Fleet Operator",
};

export const ALL_SDG_SECTORS: ReadonlyArray<SDGOption<SDGSector>> = [
  { value: "ev_manufacturer", label: SDG_SECTOR_LABELS.ev_manufacturer },
  { value: "charging_provider", label: SDG_SECTOR_LABELS.charging_provider },
  { value: "university", label: SDG_SECTOR_LABELS.university },
  { value: "research_institute", label: SDG_SECTOR_LABELS.research_institute },
  { value: "renewable_energy", label: SDG_SECTOR_LABELS.renewable_energy },
  { value: "policy_ngo", label: SDG_SECTOR_LABELS.policy_ngo },
  { value: "fleet_operator", label: SDG_SECTOR_LABELS.fleet_operator },
];

export const SDG_FOCUS_AREA_LABELS: Record<SDGFocusArea, string> = {
  clean_energy_grid: "Clean Energy & Grid",
  charging_infrastructure: "Charging Infrastructure",
  open_telemetry_research: "Open Telemetry Research",
  battery_lifecycle: "Battery Lifecycle",
  fleet_electrification: "Fleet Electrification",
  policy_standards: "Policy & Standards",
};

export const ALL_SDG_FOCUS_AREAS: ReadonlyArray<SDGOption<SDGFocusArea>> = [
  { value: "clean_energy_grid", label: SDG_FOCUS_AREA_LABELS.clean_energy_grid },
  {
    value: "charging_infrastructure",
    label: SDG_FOCUS_AREA_LABELS.charging_infrastructure,
  },
  {
    value: "open_telemetry_research",
    label: SDG_FOCUS_AREA_LABELS.open_telemetry_research,
  },
  { value: "battery_lifecycle", label: SDG_FOCUS_AREA_LABELS.battery_lifecycle },
  {
    value: "fleet_electrification",
    label: SDG_FOCUS_AREA_LABELS.fleet_electrification,
  },
  { value: "policy_standards", label: SDG_FOCUS_AREA_LABELS.policy_standards },
];

export const SDG_VERIFICATION_STATUS_LABELS: Record<SDGVerificationStatus, string> = {
  pending: "Pending Admin Verification",
  verified: "Verified Partner",
  rejected: "Rejected",
};

export const SDG_COLLABORATION_TYPE_LABELS: Record<SDGCollaborationType, string> = {
  research_data: "Research & Open Data",
  pilot_deployment: "Pilot Deployment",
  charging_corridor: "Charging Corridor",
  curriculum_training: "Curriculum & Training",
  renewable_integration: "Renewable Integration",
  policy_working_group: "Policy Working Group",
};

export const ALL_SDG_COLLABORATION_TYPES: ReadonlyArray<SDGOption<SDGCollaborationType>> = [
  { value: "research_data", label: SDG_COLLABORATION_TYPE_LABELS.research_data },
  { value: "pilot_deployment", label: SDG_COLLABORATION_TYPE_LABELS.pilot_deployment },
  { value: "charging_corridor", label: SDG_COLLABORATION_TYPE_LABELS.charging_corridor },
  { value: "curriculum_training", label: SDG_COLLABORATION_TYPE_LABELS.curriculum_training },
  {
    value: "renewable_integration",
    label: SDG_COLLABORATION_TYPE_LABELS.renewable_integration,
  },
  {
    value: "policy_working_group",
    label: SDG_COLLABORATION_TYPE_LABELS.policy_working_group,
  },
];

export const SDG_COLLABORATION_STATUS_LABELS: Record<SDGCollaborationStatus, string> = {
  open: "Open",
  in_progress: "In Progress",
  closed: "Closed",
};

export const ALL_SDG_COLLABORATION_STATUSES: ReadonlyArray<
  SDGOption<SDGCollaborationStatus>
> = [
  { value: "open", label: SDG_COLLABORATION_STATUS_LABELS.open },
  { value: "in_progress", label: SDG_COLLABORATION_STATUS_LABELS.in_progress },
  { value: "closed", label: SDG_COLLABORATION_STATUS_LABELS.closed },
];

export interface SDGCollaborationItem {
  id: number;
  partner_id: number | null;
  partner_organization_name: string | null;
  created_by_user_id: number | null;
  title: string;
  summary: string;
  sector: SDGSector;
  sdg_focus_area: SDGFocusArea;
  collaboration_type: SDGCollaborationType;
  region_focus: string;
  status: SDGCollaborationStatus;
  contact_email: string | null;
  external_url: string | null;
  is_seed_sample: boolean;
  created_at: string;
}

export interface SDGPartnerItem {
  id: number;
  owner_user_id: number | null;
  organization_name: string;
  sector: SDGSector;
  sdg_focus_area: SDGFocusArea;
  country: string;
  city: string | null;
  website_url: string | null;
  contact_email: string | null;
  description: string;
  verification_status: SDGVerificationStatus;
  is_seed_sample: boolean;
  collaboration_count: number;
  created_at: string;
}

export interface SDGPartnerDetailItem extends SDGPartnerItem {
  collaborations: SDGCollaborationItem[];
}

export interface SDGFacets {
  sectors: SDGSector[];
  sdg_focus_areas: SDGFocusArea[];
  countries: string[];
  verification_statuses: SDGVerificationStatus[];
  collaboration_types: SDGCollaborationType[];
  collaboration_statuses: SDGCollaborationStatus[];
}

export interface SDGPartnerListResponse {
  items: SDGPartnerItem[];
  total: number;
  limit: number;
  offset: number;
  available_facets: SDGFacets;
}

export interface SDGPartnerQueryParams {
  q?: string;
  sector?: SDGSector | null;
  sdg_focus_area?: SDGFocusArea | null;
  country?: string | null;
  verification_status?: SDGVerificationStatus | null;
  include_samples?: boolean;
  limit?: number;
  offset?: number;
}

export interface SDGPartnerCreatePayload {
  organization_name: string;
  sector: SDGSector;
  sdg_focus_area: SDGFocusArea;
  country?: string;
  city?: string | null;
  website_url?: string | null;
  contact_email?: string | null;
  description: string;
}

export interface SDGCollaborationListResponse {
  items: SDGCollaborationItem[];
  total: number;
  limit: number;
  offset: number;
  available_facets: SDGFacets;
}

export interface SDGCollaborationQueryParams {
  q?: string;
  sector?: SDGSector | null;
  sdg_focus_area?: SDGFocusArea | null;
  collaboration_type?: SDGCollaborationType | null;
  status?: SDGCollaborationStatus | null;
  partner_id?: number | null;
  include_samples?: boolean;
  limit?: number;
  offset?: number;
}

export interface SDGCollaborationCreatePayload {
  partner_id?: number | null;
  title: string;
  summary: string;
  sector: SDGSector;
  sdg_focus_area: SDGFocusArea;
  collaboration_type: SDGCollaborationType;
  region_focus?: string;
  status?: SDGCollaborationStatus;
  contact_email?: string | null;
  external_url?: string | null;
}
