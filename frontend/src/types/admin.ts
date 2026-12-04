import type { UserProfile, UserRole } from "@/types/auth";
import type { MLModelInfo } from "@/types/predict";
import type { SDGPartnerItem, SDGVerificationStatus } from "@/types/sdg";
import type {
  StationAvailabilityStatus,
  StationProvenanceStatus,
} from "@/types/navigation";
import type {
  ProvenanceSourceType,
  ProvenanceStatus,
  VehicleCategory,
} from "@/types/vehicle";

export type ReportTargetType = "vehicle" | "station" | "route";
export type ReportStatus = "open" | "under_review" | "resolved" | "rejected";

export type AdminConsoleTab =
  | "overview"
  | "vehicles"
  | "stations"
  | "users"
  | "sdg"
  | "reports"
  | "ml";

export const REPORT_TARGET_TYPE_LABELS: Record<ReportTargetType, string> = {
  vehicle: "Vehicle Spec",
  station: "Charging Station",
  route: "Planned Route",
};

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  open: "Open",
  under_review: "Under Review",
  resolved: "Resolved",
  rejected: "Rejected",
};

export const ALL_REPORT_STATUSES: ReadonlyArray<{
  value: ReportStatus;
  label: string;
}> = [
  { value: "open", label: REPORT_STATUS_LABELS.open },
  { value: "under_review", label: REPORT_STATUS_LABELS.under_review },
  { value: "resolved", label: REPORT_STATUS_LABELS.resolved },
  { value: "rejected", label: REPORT_STATUS_LABELS.rejected },
];

export const ALL_REPORT_TARGET_TYPES: ReadonlyArray<{
  value: ReportTargetType;
  label: string;
}> = [
  { value: "vehicle", label: REPORT_TARGET_TYPE_LABELS.vehicle },
  { value: "station", label: REPORT_TARGET_TYPE_LABELS.station },
  { value: "route", label: REPORT_TARGET_TYPE_LABELS.route },
];

export interface ReportCreatePayload {
  target_type: ReportTargetType;
  target_id?: number | null;
  field_name?: string | null;
  suggested_value?: string | null;
  description: string;
  source_url?: string | null;
}

export interface ReportReviewUpdatePayload {
  status: ReportStatus;
  admin_notes?: string | null;
}

export interface ReportResponse {
  id: number;
  reporter_user_id: number | null;
  reporter_email: string | null;
  target_type: ReportTargetType;
  target_id: number | null;
  field_name: string | null;
  suggested_value: string | null;
  description: string;
  source_url: string | null;
  status: ReportStatus;
  admin_notes: string | null;
  reviewed_by_user_id: number | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface AdminOverviewResponse {
  users_count: number;
  active_users_count: number;
  vehicles_count: number;
  stations_count: number;
  live_verified_stations_count: number;
  sdg_partners_count: number;
  pending_sdg_partners_count: number;
  sdg_collaborations_count: number;
  total_reports_count: number;
  open_reports_count: number;
  ml_models_count: number;
  active_ml_model_version: string | null;
  provenance_status_counts: Record<string, number>;
}

export interface AdminProvenanceUpsertPayload {
  field_name: string;
  provenance_status: ProvenanceStatus;
  source_url?: string | null;
  source_type?: ProvenanceSourceType | null;
  market_country?: string | null;
  model_year?: number | null;
  last_verified_at?: string | null;
  notes?: string | null;
}

export interface AdminVehicleCreatePayload {
  make: string;
  model: string;
  variant?: string | null;
  model_year?: number | null;
  market_country?: string | null;
  category: VehicleCategory;
  battery_capacity_kwh?: number | null;
  usable_battery_kwh?: number | null;
  claimed_range_km?: number | null;
  range_test_cycle?: string | null;
  motor_power_kw?: number | null;
  curb_weight_kg?: number | null;
  drag_coefficient?: number | null;
  frontal_area_m2?: number | null;
  max_ac_kw?: number | null;
  max_dc_kw?: number | null;
  supported_connectors?: string[] | null;
  model_3d_category?: VehicleCategory | null;
  model_3d_asset_url?: string | null;
  is_generic_3d_fallback?: boolean;
  provenance?: AdminProvenanceUpsertPayload[];
}

export type AdminVehicleUpdatePayload = Partial<AdminVehicleCreatePayload>;

export interface AdminConnectorInputPayload {
  connector_type: string;
  power_kw?: number | null;
  count?: number | null;
  provenance_status?: StationProvenanceStatus;
}

export interface AdminStationCreatePayload {
  name: string;
  operator?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string;
  latitude: number;
  longitude: number;
  address?: string | null;
  access_type?: string | null;
  static_provenance_status?: StationProvenanceStatus;
  source_url?: string | null;
  source_type?: string | null;
  last_verified_at?: string | null;
  availability_status?: StationAvailabilityStatus;
  is_live_verified?: boolean;
  last_live_check_at?: string | null;
  connectors?: AdminConnectorInputPayload[];
}

export type AdminStationUpdatePayload = Partial<AdminStationCreatePayload>;

export interface AdminUserQueryParams {
  q?: string;
  role?: UserRole | null;
  is_active?: boolean | null;
  limit?: number;
  offset?: number;
}

export interface AdminUserUpdatePayload {
  role?: UserRole;
  is_active?: boolean;
}

export interface AdminUserListResponse {
  items: UserProfile[];
  total: number;
}

export interface AdminSDGPartnerQueryParams {
  verification_status?: SDGVerificationStatus | null;
  q?: string;
}

export interface AdminSDGVerifyUpdatePayload {
  verification_status: SDGVerificationStatus;
}

export interface AdminReportQueryParams {
  status?: ReportStatus | null;
  target_type?: ReportTargetType | null;
}

export interface AdminMLActivateUpdatePayload {
  is_active: boolean;
}

export interface AdminMLEvaluateRequestPayload {
  static_path: string;
  dynamic_paths: string[];
  version: string;
  activate?: boolean;
  include_phev?: boolean;
}

export interface AdminMLModelListResponse {
  models: MLModelInfo[];
  active_model: MLModelInfo | null;
  total: number;
  policy_notice: string;
}

export type AdminManagedPartner = SDGPartnerItem;
