export type VehicleCategory =
  | "car"
  | "two_wheeler"
  | "three_wheeler"
  | "bus"
  | "truck"
  | "van"
  | "pickup"
  | "commercial";

export type ProvenanceStatus =
  | "verified"
  | "estimated"
  | "unknown"
  | "unavailable";

export type ProvenanceSourceType =
  | "oem_spec"
  | "gov_homologation"
  | "manufacturer_brochure"
  | "open_dataset"
  | "physics_derived";

export type VehicleSortOption =
  | "make"
  | "range_desc"
  | "battery_desc"
  | "year_desc";

export interface VehicleCategoryOption {
  slug: VehicleCategory;
  label: string;
}

export const ALL_VEHICLE_CATEGORIES: ReadonlyArray<VehicleCategoryOption> = [
  { slug: "car", label: "Cars" },
  { slug: "two_wheeler", label: "Two-Wheelers" },
  { slug: "three_wheeler", label: "Three-Wheelers" },
  { slug: "bus", label: "Buses" },
  { slug: "truck", label: "Trucks" },
  { slug: "van", label: "Vans" },
  { slug: "pickup", label: "Pickups" },
  { slug: "commercial", label: "Commercial" },
];

export const VEHICLE_CATEGORY_LABELS: Record<VehicleCategory, string> = {
  car: "Cars",
  two_wheeler: "Two-Wheelers",
  three_wheeler: "Three-Wheelers",
  bus: "Buses",
  truck: "Trucks",
  van: "Vans",
  pickup: "Pickups",
  commercial: "Commercial",
};

export const SOURCE_TYPE_LABELS: Record<ProvenanceSourceType, string> = {
  oem_spec: "OEM Spec",
  gov_homologation: "Gov Homologation",
  manufacturer_brochure: "Manufacturer Brochure",
  open_dataset: "Open Dataset",
  physics_derived: "Physics Derived",
};

export const PROVENANCE_STATUS_LABELS: Record<ProvenanceStatus, string> = {
  verified: "Verified",
  estimated: "Estimated",
  unknown: "Unknown",
  unavailable: "Unavailable",
};

export interface ProvenanceSummary {
  verified_count: number;
  estimated_count: number;
  unknown_count: number;
  unavailable_count: number;
  total_fields: number;
}

export interface VehicleSpecProvenance {
  id: number;
  field_name: string;
  provenance_status: ProvenanceStatus;
  source_url: string | null;
  source_type: ProvenanceSourceType | null;
  market_country: string | null;
  model_year: number | null;
  last_verified_at: string | null;
  notes: string | null;
}

export interface VehicleSummary {
  id: number;
  make: string;
  model: string;
  variant: string | null;
  model_year: number | null;
  market_country: string | null;
  category: VehicleCategory;

  battery_capacity_kwh: number | null;
  usable_battery_kwh: number | null;
  claimed_range_km: number | null;
  range_test_cycle: string | null;
  motor_power_kw: number | null;
  curb_weight_kg: number | null;
  drag_coefficient: number | null;
  frontal_area_m2: number | null;
  max_ac_kw: number | null;
  max_dc_kw: number | null;
  supported_connectors: string[] | null;

  model_3d_category: VehicleCategory;
  model_3d_asset_url: string | null;
  is_generic_3d_fallback: boolean;

  image_url?: string | null;
  image_source_url?: string | null;
  image_attribution?: string | null;
  image_license?: string | null;

  provenance_summary: ProvenanceSummary;
}

export interface VehicleDetail extends VehicleSummary {
  created_at: string;
  provenance_records: VehicleSpecProvenance[];
}

export interface VehicleFacets {
  categories: VehicleCategory[];
  market_countries: string[];
  connectors: string[];
}

export interface VehicleListResponse {
  items: VehicleSummary[];
  total: number;
  limit: number;
  offset: number;
  available_facets: VehicleFacets;
}

export interface ComparisonFieldMeta {
  field_name: string;
  label: string;
  unit: string | null;
  group: string;
}

export interface VehicleCompareResponse {
  vehicles: VehicleDetail[];
  comparison_fields: ComparisonFieldMeta[];
}

export interface VehicleQueryParams {
  q?: string;
  category?: VehicleCategory | VehicleCategory[] | null;
  market_country?: string | null;
  connector?: string | null;
  min_range_km?: number | null;
  sort_by?: VehicleSortOption;
  limit?: number;
  offset?: number;
}
