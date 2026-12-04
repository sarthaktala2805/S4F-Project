"""Pydantic v2 request and response schemas for Community Reports and the Admin Console."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.auth import UserResponse, UserRole
from app.schemas.predict import MLModelResponse
from app.schemas.sdg import SDGVerificationStatus
from app.schemas.station import StationAvailabilityStatus, StationProvenanceStatus
from app.schemas.vehicle import ProvenanceSourceType, ProvenanceStatus, VehicleCategory

ReportTargetType = Literal["vehicle", "station", "route"]
ReportStatus = Literal["open", "under_review", "resolved", "rejected"]


def _strip_optional_text(value: str | None) -> str | None:
    """Normalize optional strings by stripping whitespace and turning blanks into None."""
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def _require_non_blank(value: str, field_label: str) -> str:
    """Strip surrounding whitespace and reject blank-only strings."""
    stripped = value.strip()
    if not stripped:
        raise ValueError(f"{field_label} must not be blank.")
    return stripped


def _validate_optional_http_url(value: str | None, field_label: str) -> str | None:
    """Validate optional URLs use http:// or https:// with a non-empty host."""
    cleaned = _strip_optional_text(value)
    if cleaned is None:
        return None
    if any(ch.isspace() for ch in cleaned):
        raise ValueError(f"{field_label} must not contain whitespace.")
    lower = cleaned.lower()
    if lower.startswith("https://"):
        host = cleaned[len("https://") :].split("/", 1)[0]
        if host:
            return cleaned
    elif lower.startswith("http://"):
        host = cleaned[len("http://") :].split("/", 1)[0]
        if host:
            return cleaned
    raise ValueError(f"{field_label} must start with http:// or https://.")


def _validate_optional_asset_url(value: str | None) -> str | None:
    """Allow http(s) URLs or root-relative asset paths when non-null."""
    cleaned = _strip_optional_text(value)
    if cleaned is None:
        return None
    if any(ch.isspace() for ch in cleaned):
        raise ValueError("model_3d_asset_url must not contain whitespace.")
    if cleaned.startswith("/"):
        return cleaned
    return _validate_optional_http_url(cleaned, "model_3d_asset_url")


def _clean_connector_list(value: list[str] | None) -> list[str] | None:
    """Normalize connector lists while preserving explicit None."""
    if value is None:
        return None
    cleaned = [str(item).strip() for item in value if str(item).strip()]
    if not cleaned:
        raise ValueError("supported_connectors cannot be an empty list; omit or pass null instead.")
    return cleaned


class ReportCreate(BaseModel):
    """Payload for submitting a community data-correction or provenance report."""

    target_type: ReportTargetType
    target_id: int | None = Field(default=None, gt=0)
    field_name: str | None = Field(default=None, max_length=100)
    suggested_value: str | None = Field(default=None, max_length=512)
    description: str = Field(min_length=5, max_length=2000)
    source_url: str | None = Field(default=None, max_length=1024)

    @field_validator("field_name", "suggested_value")
    @classmethod
    def _clean_optional_fields(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @field_validator("description")
    @classmethod
    def _validate_description(cls, value: str) -> str:
        stripped = _require_non_blank(value, "description")
        if len(stripped) < 5:
            raise ValueError("description must be at least 5 non-whitespace characters.")
        return stripped

    @field_validator("source_url")
    @classmethod
    def _validate_source_url(cls, value: str | None) -> str | None:
        return _validate_optional_http_url(value, "source_url")


class ReportReviewUpdate(BaseModel):
    """Admin moderation update for a community data-correction report."""

    status: ReportStatus
    admin_notes: str | None = Field(default=None, max_length=2000)

    @field_validator("admin_notes")
    @classmethod
    def _clean_admin_notes(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)


class ReportResponse(BaseModel):
    """Serialized community report with optional reporter email and moderation metadata."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    reporter_user_id: int | None
    reporter_email: str | None = None
    target_type: ReportTargetType
    target_id: int | None
    field_name: str | None
    suggested_value: str | None
    description: str
    source_url: str | None
    status: ReportStatus
    admin_notes: str | None
    reviewed_by_user_id: int | None
    reviewed_at: datetime | None
    created_at: datetime


class AdminOverviewResponse(BaseModel):
    """Platform-wide governance summary counts for the Admin Console."""

    users_count: int = Field(ge=0)
    active_users_count: int = Field(ge=0)
    vehicles_count: int = Field(ge=0)
    stations_count: int = Field(ge=0)
    live_verified_stations_count: int = Field(ge=0)
    sdg_partners_count: int = Field(ge=0)
    pending_sdg_partners_count: int = Field(ge=0)
    sdg_collaborations_count: int = Field(ge=0)
    total_reports_count: int = Field(ge=0)
    open_reports_count: int = Field(ge=0)
    ml_models_count: int = Field(ge=0)
    active_ml_model_version: str | None = None
    provenance_status_counts: dict[str, int]


class AdminProvenanceUpsert(BaseModel):
    """Per-specification provenance metadata upsert payload for Admin EV management."""

    field_name: str = Field(min_length=1, max_length=100)
    provenance_status: ProvenanceStatus
    source_url: str | None = Field(default=None, max_length=1024)
    source_type: ProvenanceSourceType | None = None
    market_country: str | None = Field(default=None, max_length=100)
    model_year: int | None = Field(default=None, ge=1990, le=2100)
    last_verified_at: datetime | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("field_name")
    @classmethod
    def _validate_field_name(cls, value: str) -> str:
        return _require_non_blank(value, "field_name")

    @field_validator("source_url")
    @classmethod
    def _validate_source_url(cls, value: str | None) -> str | None:
        return _validate_optional_http_url(value, "source_url")

    @field_validator("market_country", "notes")
    @classmethod
    def _clean_optional_meta(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)


class AdminVehicleCreate(BaseModel):
    """Admin EV creation payload preserving nullability for all unverified technical specs."""

    make: str = Field(min_length=1, max_length=100)
    model: str = Field(min_length=1, max_length=120)
    variant: str | None = Field(default=None, max_length=120)
    model_year: int | None = Field(default=None, ge=1990, le=2100)
    market_country: str | None = Field(default=None, max_length=100)
    category: VehicleCategory

    # Technical specifications strictly remain nullable (never defaulted to 0)
    battery_capacity_kwh: float | None = Field(default=None, gt=0)
    usable_battery_kwh: float | None = Field(default=None, gt=0)
    claimed_range_km: float | None = Field(default=None, gt=0)
    range_test_cycle: str | None = Field(default=None, max_length=32)
    motor_power_kw: float | None = Field(default=None, gt=0)
    curb_weight_kg: float | None = Field(default=None, gt=0)
    drag_coefficient: float | None = Field(default=None, gt=0)
    frontal_area_m2: float | None = Field(default=None, gt=0)
    max_ac_kw: float | None = Field(default=None, gt=0)
    max_dc_kw: float | None = Field(default=None, gt=0)
    supported_connectors: list[str] | None = None

    model_3d_category: VehicleCategory | None = None
    model_3d_asset_url: str | None = Field(default=None, max_length=512)
    is_generic_3d_fallback: bool = True

    provenance: list[AdminProvenanceUpsert] = Field(default_factory=list)

    @field_validator("make", "model")
    @classmethod
    def _validate_required_text(cls, value: str, info: Any) -> str:
        return _require_non_blank(value, info.field_name or "field")

    @field_validator("variant", "market_country", "range_test_cycle")
    @classmethod
    def _clean_optional_strings(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @field_validator("supported_connectors")
    @classmethod
    def _validate_connectors(cls, value: list[str] | None) -> list[str] | None:
        return _clean_connector_list(value)

    @field_validator("model_3d_asset_url")
    @classmethod
    def _validate_asset_url(cls, value: str | None) -> str | None:
        return _validate_optional_asset_url(value)

    @model_validator(mode="after")
    def _validate_battery_bounds(self) -> "AdminVehicleCreate":
        if (
            self.battery_capacity_kwh is not None
            and self.usable_battery_kwh is not None
            and self.usable_battery_kwh > self.battery_capacity_kwh
        ):
            raise ValueError("usable_battery_kwh cannot exceed battery_capacity_kwh.")
        return self


class AdminVehicleUpdate(BaseModel):
    """Partial Admin EV update payload preserving nullability for unverified technical specs."""

    make: str | None = Field(default=None, min_length=1, max_length=100)
    model: str | None = Field(default=None, min_length=1, max_length=120)
    variant: str | None = Field(default=None, max_length=120)
    model_year: int | None = Field(default=None, ge=1990, le=2100)
    market_country: str | None = Field(default=None, max_length=100)
    category: VehicleCategory | None = None

    battery_capacity_kwh: float | None = Field(default=None, gt=0)
    usable_battery_kwh: float | None = Field(default=None, gt=0)
    claimed_range_km: float | None = Field(default=None, gt=0)
    range_test_cycle: str | None = Field(default=None, max_length=32)
    motor_power_kw: float | None = Field(default=None, gt=0)
    curb_weight_kg: float | None = Field(default=None, gt=0)
    drag_coefficient: float | None = Field(default=None, gt=0)
    frontal_area_m2: float | None = Field(default=None, gt=0)
    max_ac_kw: float | None = Field(default=None, gt=0)
    max_dc_kw: float | None = Field(default=None, gt=0)
    supported_connectors: list[str] | None = None

    model_3d_category: VehicleCategory | None = None
    model_3d_asset_url: str | None = Field(default=None, max_length=512)
    is_generic_3d_fallback: bool | None = None

    provenance: list[AdminProvenanceUpsert] | None = None

    @field_validator("make", "model")
    @classmethod
    def _validate_optional_required_text(cls, value: str | None, info: Any) -> str | None:
        if value is None:
            return None
        return _require_non_blank(value, info.field_name or "field")

    @field_validator("variant", "market_country", "range_test_cycle")
    @classmethod
    def _clean_optional_strings(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @field_validator("supported_connectors")
    @classmethod
    def _validate_connectors(cls, value: list[str] | None) -> list[str] | None:
        return _clean_connector_list(value)

    @field_validator("model_3d_asset_url")
    @classmethod
    def _validate_asset_url(cls, value: str | None) -> str | None:
        return _validate_optional_asset_url(value)

    @model_validator(mode="after")
    def _reject_null_non_nullable_fields(self) -> "AdminVehicleUpdate":
        non_nullable = (
            "make",
            "model",
            "category",
            "model_3d_category",
            "is_generic_3d_fallback",
        )
        for field_name in non_nullable:
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null.")
        if (
            self.battery_capacity_kwh is not None
            and self.usable_battery_kwh is not None
            and self.usable_battery_kwh > self.battery_capacity_kwh
        ):
            raise ValueError("usable_battery_kwh cannot exceed battery_capacity_kwh.")
        return self


class AdminConnectorInput(BaseModel):
    """Connector bay specification input for Admin station management."""

    connector_type: str = Field(min_length=1, max_length=64)
    power_kw: float | None = Field(default=None, gt=0)
    count: int | None = Field(default=None, ge=1)
    provenance_status: StationProvenanceStatus = "unknown"

    @field_validator("connector_type")
    @classmethod
    def _validate_connector_type(cls, value: str) -> str:
        return _require_non_blank(value, "connector_type")


class AdminStationCreate(BaseModel):
    """Admin charging station creation payload enforcing static-vs-live separation defaults."""

    name: str = Field(min_length=1, max_length=255)
    operator: str | None = Field(default=None, max_length=150)
    city: str | None = Field(default=None, max_length=120)
    state: str | None = Field(default=None, max_length=120)
    country: str = Field(default="India", min_length=1, max_length=100)
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    address: str | None = None
    access_type: str | None = Field(default=None, max_length=64)

    static_provenance_status: StationProvenanceStatus = "unknown"
    source_url: str | None = Field(default=None, max_length=1024)
    source_type: str | None = Field(default=None, max_length=64)
    last_verified_at: datetime | None = None

    availability_status: StationAvailabilityStatus = "unknown"
    is_live_verified: bool = False
    last_live_check_at: datetime | None = None

    connectors: list[AdminConnectorInput] = Field(default_factory=list)

    @field_validator("name", "country")
    @classmethod
    def _validate_required_text(cls, value: str, info: Any) -> str:
        return _require_non_blank(value, info.field_name or "field")

    @field_validator("operator", "city", "state", "address", "access_type", "source_type")
    @classmethod
    def _clean_optional_strings(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @field_validator("source_url")
    @classmethod
    def _validate_source_url(cls, value: str | None) -> str | None:
        return _validate_optional_http_url(value, "source_url")


class AdminStationUpdate(BaseModel):
    """Partial Admin charging station update payload."""

    name: str | None = Field(default=None, min_length=1, max_length=255)
    operator: str | None = Field(default=None, max_length=150)
    city: str | None = Field(default=None, max_length=120)
    state: str | None = Field(default=None, max_length=120)
    country: str | None = Field(default=None, min_length=1, max_length=100)
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    address: str | None = None
    access_type: str | None = Field(default=None, max_length=64)

    static_provenance_status: StationProvenanceStatus | None = None
    source_url: str | None = Field(default=None, max_length=1024)
    source_type: str | None = Field(default=None, max_length=64)
    last_verified_at: datetime | None = None

    availability_status: StationAvailabilityStatus | None = None
    is_live_verified: bool | None = None
    last_live_check_at: datetime | None = None

    connectors: list[AdminConnectorInput] | None = None

    @field_validator("name", "country")
    @classmethod
    def _validate_optional_required_text(cls, value: str | None, info: Any) -> str | None:
        if value is None:
            return None
        return _require_non_blank(value, info.field_name or "field")

    @field_validator("operator", "city", "state", "address", "access_type", "source_type")
    @classmethod
    def _clean_optional_strings(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @field_validator("source_url")
    @classmethod
    def _validate_source_url(cls, value: str | None) -> str | None:
        return _validate_optional_http_url(value, "source_url")

    @model_validator(mode="after")
    def _reject_null_non_nullable_fields(self) -> "AdminStationUpdate":
        non_nullable = (
            "name",
            "country",
            "latitude",
            "longitude",
            "static_provenance_status",
            "availability_status",
            "is_live_verified",
        )
        for field_name in non_nullable:
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null.")
        return self


class AdminUserUpdate(BaseModel):
    """Admin role and activation status update payload for user accounts."""

    role: UserRole | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def _reject_null_fields(self) -> "AdminUserUpdate":
        for field_name in ("role", "is_active"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null.")
        return self


class AdminUserListResponse(BaseModel):
    """Paginated user account listing excluding password hashes."""

    items: list[UserResponse]
    total: int = Field(ge=0)


class AdminSDGVerifyUpdate(BaseModel):
    """Admin moderation payload for verifying or rejecting an SDG 17 partner."""

    verification_status: SDGVerificationStatus


class AdminSDGCollaborationStatusUpdate(BaseModel):
    """Admin moderation payload for updating an SDG 17 collaboration status."""

    status: Literal["open", "in_progress", "closed"]


class AdminMLActivateUpdate(BaseModel):
    """Admin activation toggle for a registered empirical ML model."""

    is_active: bool


class AdminMLEvaluateRequest(BaseModel):
    """Admin request to train and evaluate an empirical ML model on real local gsoh/VED files."""

    static_path: str = Field(min_length=1, max_length=512)
    dynamic_paths: list[str] = Field(min_length=1)
    version: str = Field(min_length=1, max_length=64)
    activate: bool = False
    include_phev: bool = False

    @field_validator("static_path", "version")
    @classmethod
    def _validate_non_blank_strings(cls, value: str, info: Any) -> str:
        return _require_non_blank(value, info.field_name or "field")

    @field_validator("dynamic_paths")
    @classmethod
    def _validate_dynamic_paths(cls, values: list[str]) -> list[str]:
        cleaned = [item.strip() for item in values if item and item.strip()]
        if not cleaned or len(cleaned) != len(values):
            raise ValueError("dynamic_paths must contain non-blank file paths.")
        return cleaned


class AdminMLModelListResponse(BaseModel):
    """Admin ML model registry listing with active reference and real-data-only policy notice."""

    models: list[MLModelResponse]
    active_model: MLModelResponse | None = None
    total: int = Field(ge=0)
    policy_notice: str
