import type { UserProfile } from "@/types/auth";
import type { GeoJsonLineString, RouteStrategy } from "@/types/navigation";
import type { CalculationMethod } from "@/types/predict";
import type { VehicleCategory } from "@/types/vehicle";

export interface GarageVehicleBrief {
  id: number;
  make: string;
  model: string;
  variant: string | null;
  model_year: number | null;
  category: VehicleCategory;
  battery_capacity_kwh: number | null;
  usable_battery_kwh: number | null;
  claimed_range_km: number | null;
  supported_connectors: string[] | null;
  model_3d_category: VehicleCategory;
  image_url?: string | null;
  image_source_url?: string | null;
  image_attribution?: string | null;
  image_license?: string | null;
}

export interface UserVehicleItem {
  id: number;
  user_id: number;
  vehicle_id: number;
  nickname: string | null;
  current_soc_percent: number | null;
  is_primary: boolean;
  created_at: string;
  vehicle: GarageVehicleBrief;
}

export interface UserVehicleCreatePayload {
  vehicle_id: number;
  nickname?: string | null;
  current_soc_percent?: number | null;
  is_primary?: boolean;
}

export interface UserVehicleUpdatePayload {
  nickname?: string | null;
  current_soc_percent?: number | null;
  is_primary?: boolean;
}

export interface SavedRouteItem {
  id: number;
  user_id: number;
  vehicle_id: number | null;
  vehicle_label: string | null;
  name: string;
  origin_label: string;
  destination_label: string;
  origin_lat: number;
  origin_lon: number;
  destination_lat: number;
  destination_lon: number;
  route_geojson: GeoJsonLineString;
  strategy: RouteStrategy;
  provider: string;
  distance_km: number;
  duration_min: number;
  predicted_kwh: number;
  calculation_method: CalculationMethod;
  starting_soc_percent: number | null;
  estimated_end_soc_percent: number | null;
  notes: string | null;
  created_at: string;
}

export interface SavedRouteCreatePayload {
  vehicle_id?: number | null;
  name: string;
  origin_label: string;
  destination_label: string;
  origin_lat: number;
  origin_lon: number;
  destination_lat: number;
  destination_lon: number;
  route_geojson: GeoJsonLineString;
  strategy?: RouteStrategy;
  provider?: string;
  distance_km: number;
  duration_min: number;
  predicted_kwh: number;
  calculation_method?: CalculationMethod;
  starting_soc_percent?: number | null;
  estimated_end_soc_percent?: number | null;
  notes?: string | null;
}

export interface JourneyItem {
  id: number;
  user_id: number;
  vehicle_id: number | null;
  saved_route_id: number | null;
  vehicle_label: string | null;
  title: string;
  origin_label: string;
  destination_label: string;
  route_geojson: GeoJsonLineString | null;
  strategy: RouteStrategy | null;
  distance_km: number;
  duration_min: number | null;
  predicted_kwh: number;
  actual_kwh: number | null;
  calculation_method: CalculationMethod;
  start_soc_percent: number | null;
  end_soc_percent: number | null;
  ambient_temp_c: number | null;
  road_condition: string | null;
  notes: string | null;
  traveled_at: string;
  created_at: string;
  wh_per_km_predicted: number;
  wh_per_km_actual: number | null;
}

export interface JourneyCreatePayload {
  vehicle_id?: number | null;
  saved_route_id?: number | null;
  title: string;
  origin_label: string;
  destination_label: string;
  route_geojson?: GeoJsonLineString | null;
  strategy?: RouteStrategy | null;
  distance_km: number;
  duration_min?: number | null;
  predicted_kwh: number;
  actual_kwh?: number | null;
  calculation_method?: CalculationMethod;
  start_soc_percent?: number | null;
  end_soc_percent?: number | null;
  ambient_temp_c?: number | null;
  road_condition?: string | null;
  notes?: string | null;
  traveled_at?: string | null;
}

export interface JourneyUpdatePayload {
  title?: string;
  actual_kwh?: number | null;
  duration_min?: number | null;
  start_soc_percent?: number | null;
  end_soc_percent?: number | null;
  notes?: string | null;
  traveled_at?: string;
}

export interface MethodEnergyBreakdown {
  calculation_method: CalculationMethod;
  journey_count: number;
  logged_actual_count: number;
  total_distance_km: number;
  total_predicted_kwh: number;
  total_actual_kwh: number | null;
  average_predicted_wh_per_km: number | null;
  average_actual_wh_per_km: number | null;
}

export interface CategoryEnergyBreakdown {
  vehicle_category: VehicleCategory | "unspecified";
  journey_count: number;
  logged_actual_count: number;
  total_distance_km: number;
  total_predicted_kwh: number;
  total_actual_kwh: number | null;
  average_predicted_wh_per_km: number | null;
  average_actual_wh_per_km: number | null;
}

export interface JourneyAnalyticsPoint {
  journey_id: number;
  title: string;
  traveled_at: string;
  distance_km: number;
  predicted_kwh: number;
  actual_kwh: number | null;
  wh_per_km_predicted: number;
  wh_per_km_actual: number | null;
  calculation_method: CalculationMethod;
  vehicle_label: string | null;
}

export interface EnergyAnalyticsSummary {
  journey_count: number;
  logged_actual_count: number;
  total_distance_km: number;
  total_predicted_kwh: number;
  total_actual_kwh: number | null;
  average_predicted_wh_per_km: number | null;
  average_actual_wh_per_km: number | null;
  prediction_vs_actual_delta_percent: number | null;
  method_breakdown: MethodEnergyBreakdown[];
  category_breakdown: CategoryEnergyBreakdown[];
  recent_journeys_series: JourneyAnalyticsPoint[];
}

export interface DashboardSummaryResponse {
  user: UserProfile;
  garage_vehicle_count: number;
  saved_route_count: number;
  journey_count: number;
  primary_vehicle: UserVehicleItem | null;
  analytics: EnergyAnalyticsSummary;
}
