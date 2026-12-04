import type {
  BatteryCapacitySource,
  EnergyFactorBreakdown,
  RoadCondition,
  SpecAssumption,
} from "@/types/predict";
import type { VehicleCategory } from "@/types/vehicle";

export type RouteStrategy =
  | "shortest"
  | "fastest"
  | "energy_efficient"
  | "balanced";

export type RoutingProviderName = "osrm" | "openrouteservice";

export type MapViewMode = "2d" | "3d";

export type MapStyleMode = "standard" | "satellite" | "terrain";

export type MapPickMode = "none" | "origin" | "destination";

export interface SelectedLocationPoint {
  lat: number;
  lon: number;
  label: string;
  isReverseGeocoded?: boolean;
}

export type NavigationMode = "preview" | "live_gps";

export type StationProvenanceStatus =
  | "verified"
  | "estimated"
  | "unknown"
  | "unavailable";

export type StationAvailabilityStatus =
  | "available"
  | "occupied"
  | "offline"
  | "unknown"
  | "unavailable";

export type CompatibilityMatch = "exact" | "ac_compatible";

export interface Coordinate {
  lat: number;
  lon: number;
}

export interface GeoJsonLineString {
  type: "LineString";
  coordinates: number[][];
}

export interface ElevationPoint {
  distance_km: number;
  elevation_m: number;
}

export interface ChargingConnector {
  id: number;
  connector_type: string;
  power_kw: number | null;
  count: number | null;
  provenance_status: StationProvenanceStatus;
}

export interface ChargingStation {
  id: number;
  name: string;
  operator: string | null;
  city: string | null;
  state: string | null;
  country: string;
  latitude: number;
  longitude: number;
  address: string | null;
  access_type: string | null;
  static_provenance_status: StationProvenanceStatus;
  source_url: string | null;
  source_type: string | null;
  last_verified_at: string | null;
  connectors: ChargingConnector[];

  availability_status: StationAvailabilityStatus;
  is_live_verified: boolean;
  last_live_check_at: string | null;
  live_status_disclosure: string;

  distance_km?: number | null;
  route_progress_km?: number | null;
  compatibility_match?: CompatibilityMatch | null;
  compatible_connectors: string[];
}

export interface StationListResponse {
  items: ChargingStation[];
  total: number;
  limit: number;
  offset: number;
  live_data_policy_notice: string;
  attributions: string[];
}

export interface StationQueryParams {
  q?: string;
  city?: string | null;
  state?: string | null;
  lat?: number | null;
  lon?: number | null;
  radius_km?: number | null;
  bbox?: string | null;
  connector?: string | null;
  vehicle_id?: number | null;
  access_type?: string | null;
  min_power_kw?: number | null;
  limit?: number;
  offset?: number;
}

export interface AlongRouteStationsRequest {
  geometry: GeoJsonLineString;
  corridor_radius_km?: number;
  vehicle_id?: number | null;
  starting_soc_percent?: number;
  low_battery_threshold_percent?: number;
  predicted_kwh?: number | null;
  usable_battery_kwh?: number | null;
}

export interface ChargingStopRecommendation {
  station: ChargingStation;
  route_progress_km: number;
  detour_km: number;
  projected_arrival_soc_percent: number;
  recommended_charge_to_soc_percent: number;
  estimated_charge_time_min: number | null;
  charge_time_disclosure: string | null;
  recommendation_reason: string;
}

export interface AlongRouteStationsResponse {
  corridor_stations: ChargingStation[];
  total_corridor_stations: number;
  charging_stop_needed: boolean;
  charging_stop_recommendations: ChargingStopRecommendation[];
  corridor_warnings: string[];
  live_data_policy_notice: string;
  attributions: string[];
}

export interface RoutePlanRequest {
  origin: Coordinate;
  destination: Coordinate;
  waypoints?: Coordinate[];
  vehicle_id: number;
  provider?: RoutingProviderName;
  strategies?: RouteStrategy[];
  starting_soc_percent?: number;
  low_battery_threshold_percent?: number;
  road_condition?: RoadCondition;
  ambient_temp_c?: number;
  payload_kg?: number;
  ac_hvac_enabled?: boolean;
  usable_battery_override_kwh?: number | null;
  corridor_radius_km?: number;
  include_charging_stops?: boolean;
}

export interface RouteOption {
  strategy: RouteStrategy;
  is_recommended: boolean;
  shares_geometry_with: RouteStrategy | null;
  strategy_note: string | null;
  provider: RoutingProviderName;
  geometry: GeoJsonLineString;
  distance_km: number;
  duration_min: number;
  average_speed_kmh: number;
  elevation_available: boolean;
  elevation_gain_m: number | null;
  elevation_loss_m: number | null;
  elevation_profile: ElevationPoint[] | null;
  elevation_disclosure: string | null;
  predicted_kwh: number;
  wh_per_km: number;
  calculation_method: "physics";
  provenance_label: string;
  factor_breakdown: EnergyFactorBreakdown;
  starting_soc_percent: number;
  usable_battery_kwh_used: number | null;
  battery_capacity_source: BatteryCapacitySource;
  battery_consumed_percent: number | null;
  remaining_soc_percent: number | null;
  remaining_range_km: number | null;
  low_battery_warning: boolean;
  insufficient_battery: boolean;
  charging_stop_needed: boolean;
  charging_stops: ChargingStopRecommendation[];
  corridor_station_count: number;
  charging_warnings: string[];
  warnings: string[];
  assumptions_used: SpecAssumption[];
  limitations_notice: string;
  attribution: string;
}

export interface RoutePlanResponse {
  vehicle_id: number;
  vehicle_label: string;
  vehicle_category: VehicleCategory;
  provider: RoutingProviderName;
  cached: boolean;
  routes: RouteOption[];
  recommended_strategy: RouteStrategy;
  attribution: string;
  api_policy_notice: string;
}

export interface GeocodeResult {
  place_id: string;
  display_name: string;
  lat: number;
  lon: number;
  location_type: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
}

export interface GeocodeResponse {
  query: string;
  countrycodes: string;
  results: GeocodeResult[];
  cached: boolean;
  attribution: string;
}

export interface LiveTelemetryState {
  distanceCoveredKm: number;
  remainingDistanceKm: number;
  energyUsedKwh: number;
  projectedSocPercent: number | null;
  bearingDeg: number;
  speedKmh: number;
  progressRatio: number;
  lat: number;
  lon: number;
}

export type POICategory =
  | "hospital"
  | "school"
  | "restaurant"
  | "hotel"
  | "shopping"
  | "fuel"
  | "parking"
  | "railway"
  | "bus"
  | "airport"
  | "police"
  | "bank_atm"
  | "park_attraction";

export interface POIItem {
  id: string;
  name: string;
  category: POICategory;
  lat: number;
  lon: number;
  address: string | null;
  operator: string | null;
  phone: string | null;
  website: string | null;
  opening_hours: string | null;
  osm_type: string | null;
  osm_id: number | null;
}

export interface POIListResponse {
  items: POIItem[];
  total: number;
  cached: boolean;
  zoom_required: boolean;
  notice: string | null;
  attribution: string;
}

export const POI_CATEGORY_META: ReadonlyArray<{
  id: POICategory;
  label: string;
  color: string;
}> = [
  { id: "hospital", label: "Hospitals & Clinics", color: "#ef4444" },
  { id: "school", label: "Schools & Colleges", color: "#f59e0b" },
  { id: "restaurant", label: "Restaurants & Cafes", color: "#f97316" },
  { id: "hotel", label: "Hotels", color: "#a855f7" },
  { id: "shopping", label: "Shopping & Shops", color: "#ec4899" },
  { id: "fuel", label: "Petrol Pumps", color: "#eab308" },
  { id: "parking", label: "Parking", color: "#3b82f6" },
  { id: "railway", label: "Railway Stations", color: "#6366f1" },
  { id: "bus", label: "Bus Stops", color: "#14b8a6" },
  { id: "airport", label: "Airports", color: "#0ea5e9" },
  { id: "police", label: "Police Stations", color: "#1d4ed8" },
  { id: "bank_atm", label: "ATMs & Banks", color: "#22c55e" },
  { id: "park_attraction", label: "Parks & Attractions", color: "#10b981" },
];
