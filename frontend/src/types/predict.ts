import type { VehicleCategory } from "@/types/vehicle";

export type RoadCondition =
  | "dry"
  | "wet"
  | "rough"
  | "highway"
  | "urban"
  | "hill";

export type CalculationMethod = "physics" | "ml_empirical";

export type BatteryCapacitySource =
  | "verified_usable_kwh"
  | "derived_from_gross_kwh"
  | "user_override"
  | "unavailable_missing_capacity";

export type DatasetOrigin = "authentic_ved" | "synthetic_test_fixture";

export interface RoadConditionOption {
  slug: RoadCondition;
  label: string;
}

export const ROAD_CONDITION_OPTIONS: ReadonlyArray<RoadConditionOption> = [
  { slug: "dry", label: "Dry Asphalt" },
  { slug: "wet", label: "Wet Road" },
  { slug: "rough", label: "Rough / Unpaved" },
  { slug: "highway", label: "Highway Cruise" },
  { slug: "urban", label: "Urban Stop-and-Go" },
  { slug: "hill", label: "Hilly / Mountain" },
];

export interface EnergyFactorBreakdown {
  aero_drag_kwh: number;
  rolling_resistance_kwh: number;
  grade_climb_kwh: number;
  regen_recovery_kwh: number;
  drivetrain_loss_kwh: number;
  hvac_aux_kwh: number;
  ambient_temp_adjustment_kwh: number;
}

export interface SpecAssumption {
  field_name: string;
  assumed_value: number;
  unit: string | null;
  basis: string;
}

export interface PhysicsPredictRequest {
  vehicle_id: number;
  distance_km: number;
  speed_kmh: number;
  ambient_temp_c?: number;
  road_condition?: RoadCondition;
  elevation_gain_m?: number;
  elevation_loss_m?: number;
  payload_kg?: number;
  ac_hvac_enabled?: boolean;
  curb_weight_override_kg?: number | null;
  drag_coefficient_override?: number | null;
  frontal_area_override_m2?: number | null;
}

export interface PhysicsPredictResponse {
  vehicle_id: number;
  vehicle_label: string;
  vehicle_category: VehicleCategory;
  calculation_method: "physics";
  provenance_label: string;
  predicted_kwh: number;
  wh_per_km: number;
  trip_duration_hours: number;
  factor_breakdown: EnergyFactorBreakdown;
  assumptions_used: SpecAssumption[];
  limitations_notice: string;
}

export interface RangePredictRequest extends PhysicsPredictRequest {
  starting_soc_percent?: number;
  round_trip?: boolean;
  low_battery_threshold_percent?: number;
  usable_battery_override_kwh?: number | null;
  prediction_mode?: CalculationMethod;
}

export interface LegEnergySummary {
  leg_name: "outbound" | "return";
  distance_km: number;
  elevation_gain_m: number;
  elevation_loss_m: number;
  predicted_kwh: number;
  wh_per_km: number;
  trip_duration_hours: number;
  factor_breakdown: EnergyFactorBreakdown | null;
}

export interface RangePredictResponse {
  vehicle_id: number;
  vehicle_label: string;
  vehicle_category: VehicleCategory;
  calculation_method: CalculationMethod;
  provenance_label: string;
  round_trip: boolean;
  total_distance_km: number;
  predicted_kwh: number;
  wh_per_km: number;
  legs: LegEnergySummary[];
  factor_breakdown: EnergyFactorBreakdown | null;
  fallback_triggered: boolean;
  fallback_reason: string | null;
  model_version: string | null;
  starting_soc_percent: number;
  usable_battery_kwh_used: number | null;
  battery_capacity_source: BatteryCapacitySource;
  battery_consumed_percent: number | null;
  remaining_soc_percent: number | null;
  remaining_range_km: number | null;
  low_battery_warning: boolean;
  insufficient_battery: boolean;
  warnings: string[];
  assumptions_used: SpecAssumption[];
  limitations_notice: string;
}

export interface MLCoveredProfileRule {
  make?: string;
  model?: string;
  model_year_range?: [number, number] | number[];
  model_years?: number[];
  category?: string | null;
  categories?: string[] | null;
  variant?: string | null;
  variants?: string[] | null;
  [key: string]: unknown;
}

export interface MLCoveredProfiles {
  powertrain?: string;
  allowed_makes_models?: MLCoveredProfileRule[];
  source_vehicles?: string;
  region?: string;
  phev_caveat?: string;
  [key: string]: unknown;
}

export interface MLValidationMetrics {
  mae_kwh?: number;
  rmse_kwh?: number;
  r2_kwh?: number | null;
  mae_wh_per_km?: number;
  rmse_wh_per_km?: number;
  r2_wh_per_km?: number | null;
  sample_count?: number;
  train_sample_count?: number;
  test_sample_count?: number;
  vehicle_count?: number;
  train_vehicle_count?: number;
  test_vehicle_count?: number;
  train_veh_ids?: number[];
  test_veh_ids?: number[];
  split_strategy?: string;
  split_limitations?: string[];
  dataset_origin?: DatasetOrigin | string;
  source_files?: string[];
  dataset_scope?: string;
  covered_profiles?: MLCoveredProfiles;
  feature_columns?: string[];
  target_column?: string;
  trained_at?: string;
  [key: string]: unknown;
}

export interface MLModelInfo {
  id: number;
  version: string;
  algorithm: string;
  training_dataset_name: string;
  training_dataset_license: string;
  covered_categories: string[];
  real_validation_metrics: MLValidationMetrics;
  limitations_disclosure: string;
  is_active: boolean;
  trained_at: string;
}

export interface MLModelListResponse {
  models: MLModelInfo[];
  active_model: MLModelInfo | null;
  total: number;
  disclosure_notice: string;
}

export type MLPredictRequest = PhysicsPredictRequest;

export interface MLPredictResponse {
  vehicle_id: number;
  vehicle_label: string;
  vehicle_category: VehicleCategory;
  requested_mode: "ml_empirical";
  calculation_method: CalculationMethod;
  provenance_label: string;
  ml_used: boolean;
  fallback_triggered: boolean;
  fallback_reason: string | null;
  predicted_kwh: number;
  wh_per_km: number;
  trip_duration_hours: number;
  model_info: MLModelInfo | null;
  coverage_disclosure: string;
  limitations_notice: string;
  physics_factor_breakdown: EnergyFactorBreakdown | null;
  assumptions_used: SpecAssumption[];
}
