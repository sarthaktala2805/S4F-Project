"""Pydantic v2 response schemas for Global EV catalog, provenance, and comparisons."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

VehicleCategory = Literal[
    "car",
    "two_wheeler",
    "three_wheeler",
    "bus",
    "truck",
    "van",
    "pickup",
    "commercial",
]

ProvenanceStatus = Literal["verified", "estimated", "unknown", "unavailable"]

ProvenanceSourceType = Literal[
    "oem_spec",
    "gov_homologation",
    "manufacturer_brochure",
    "open_dataset",
    "physics_derived",
]


class ProvenanceSummary(BaseModel):
    """Summary counts of provenance statuses across tracked vehicle specifications."""

    verified_count: int = Field(ge=0)
    estimated_count: int = Field(ge=0)
    unknown_count: int = Field(ge=0)
    unavailable_count: int = Field(ge=0)
    total_fields: int = Field(ge=0)


class VehicleSpecProvenanceResponse(BaseModel):
    """Per-specification verification metadata and source citation."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    field_name: str
    provenance_status: ProvenanceStatus
    source_url: str | None
    source_type: ProvenanceSourceType | None
    market_country: str | None
    model_year: int | None
    last_verified_at: datetime | None
    notes: str | None


class VehicleSummaryResponse(BaseModel):
    """EV catalog item preserving explicit null values for unverified specifications."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    make: str
    model: str
    variant: str | None
    model_year: int | None
    market_country: str | None
    category: VehicleCategory

    # Technical specifications: strictly nullable, never coerced to 0 or "N/A"
    battery_capacity_kwh: float | None
    usable_battery_kwh: float | None
    claimed_range_km: float | None
    range_test_cycle: str | None
    motor_power_kw: float | None
    curb_weight_kg: float | None
    drag_coefficient: float | None
    frontal_area_m2: float | None
    max_ac_kw: float | None
    max_dc_kw: float | None
    supported_connectors: list[str] | None

    # 3D model mapping and category fallback state
    model_3d_category: VehicleCategory
    model_3d_asset_url: str | None
    is_generic_3d_fallback: bool

    # Authentic vehicle photograph metadata (nullable)
    image_url: str | None = None
    image_source_url: str | None = None
    image_attribution: str | None = None
    image_license: str | None = None

    provenance_summary: ProvenanceSummary


class VehicleDetailResponse(VehicleSummaryResponse):
    """Full vehicle specification response with ordered per-spec provenance records."""

    created_at: datetime
    provenance_records: list[VehicleSpecProvenanceResponse]


class VehicleFacetsResponse(BaseModel):
    """Distinct filter facet values available across the EV catalog."""

    categories: list[VehicleCategory]
    market_countries: list[str]
    connectors: list[str]


class VehicleListResponse(BaseModel):
    """Paginated EV search/filter response with available catalog facets."""

    items: list[VehicleSummaryResponse]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)
    available_facets: VehicleFacetsResponse


class ComparisonFieldMeta(BaseModel):
    """Metadata describing one comparable attribute in side-by-side vehicle comparison."""

    field_name: str
    label: str
    unit: str | None
    group: str


COMPARISON_FIELDS: tuple[ComparisonFieldMeta, ...] = (
    ComparisonFieldMeta(field_name="make", label="Make", unit=None, group="identity"),
    ComparisonFieldMeta(field_name="model", label="Model", unit=None, group="identity"),
    ComparisonFieldMeta(field_name="variant", label="Variant", unit=None, group="identity"),
    ComparisonFieldMeta(field_name="model_year", label="Model Year", unit=None, group="identity"),
    ComparisonFieldMeta(
        field_name="market_country",
        label="Market / Country",
        unit=None,
        group="identity",
    ),
    ComparisonFieldMeta(field_name="category", label="Category", unit=None, group="identity"),
    ComparisonFieldMeta(
        field_name="battery_capacity_kwh",
        label="Battery Capacity",
        unit="kWh",
        group="battery",
    ),
    ComparisonFieldMeta(
        field_name="usable_battery_kwh",
        label="Usable Battery Capacity",
        unit="kWh",
        group="battery",
    ),
    ComparisonFieldMeta(
        field_name="claimed_range_km",
        label="Claimed Range",
        unit="km",
        group="battery",
    ),
    ComparisonFieldMeta(
        field_name="range_test_cycle",
        label="Range Test Cycle",
        unit=None,
        group="battery",
    ),
    ComparisonFieldMeta(
        field_name="motor_power_kw",
        label="Motor Power",
        unit="kW",
        group="performance",
    ),
    ComparisonFieldMeta(
        field_name="curb_weight_kg",
        label="Curb Weight",
        unit="kg",
        group="performance",
    ),
    ComparisonFieldMeta(
        field_name="drag_coefficient",
        label="Drag Coefficient (Cd)",
        unit=None,
        group="aerodynamics",
    ),
    ComparisonFieldMeta(
        field_name="frontal_area_m2",
        label="Frontal Area",
        unit="m²",
        group="aerodynamics",
    ),
    ComparisonFieldMeta(
        field_name="max_ac_kw",
        label="Max AC Charging Power",
        unit="kW",
        group="charging",
    ),
    ComparisonFieldMeta(
        field_name="max_dc_kw",
        label="Max DC Charging Power",
        unit="kW",
        group="charging",
    ),
    ComparisonFieldMeta(
        field_name="supported_connectors",
        label="Supported Connectors",
        unit=None,
        group="charging",
    ),
)


class VehicleCompareResponse(BaseModel):
    """Ordered side-by-side comparison of 2 to 4 electric vehicles."""

    vehicles: list[VehicleDetailResponse]
    comparison_fields: list[ComparisonFieldMeta]
