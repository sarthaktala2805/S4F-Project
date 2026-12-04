"""Pydantic v2 request and response schemas for the VoltPath SDG 17 Collaboration Hub."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

SDGSector = Literal[
    "ev_manufacturer",
    "charging_provider",
    "university",
    "research_institute",
    "renewable_energy",
    "policy_ngo",
    "fleet_operator",
]

SDGFocusArea = Literal[
    "clean_energy_grid",
    "charging_infrastructure",
    "open_telemetry_research",
    "battery_lifecycle",
    "fleet_electrification",
    "policy_standards",
]

SDGVerificationStatus = Literal["pending", "verified", "rejected"]

SDGCollaborationType = Literal[
    "research_data",
    "pilot_deployment",
    "charging_corridor",
    "curriculum_training",
    "renewable_integration",
    "policy_working_group",
]

SDGCollaborationStatus = Literal["open", "in_progress", "closed"]


def _require_non_blank(value: str, field_label: str) -> str:
    """Strip surrounding whitespace and reject blank-only strings."""
    stripped = value.strip()
    if not stripped:
        raise ValueError(f"{field_label} must not be blank.")
    return stripped


def _strip_optional_text(value: str | None) -> str | None:
    """Normalize optional strings by stripping whitespace and turning blanks into None."""
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def _normalize_optional_email_input(value: Any) -> Any:
    """Convert blank email inputs to None before EmailStr validation."""
    if value is None:
        return None
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return value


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


class SDGCollaborationResponse(BaseModel):
    """Public or owned SDG 17 collaboration initiative payload."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    partner_id: int | None
    partner_organization_name: str | None = None
    created_by_user_id: int | None
    title: str
    summary: str
    sector: SDGSector
    sdg_focus_area: SDGFocusArea
    collaboration_type: SDGCollaborationType
    region_focus: str
    status: SDGCollaborationStatus
    contact_email: str | None
    external_url: str | None
    is_seed_sample: bool
    created_at: datetime


class SDGPartnerCreate(BaseModel):
    """Payload for registering an organization in the SDG 17 partner directory."""

    organization_name: str = Field(min_length=1, max_length=200)
    sector: SDGSector
    sdg_focus_area: SDGFocusArea
    country: str = Field(default="India", min_length=1, max_length=100)
    city: str | None = Field(default=None, max_length=120)
    website_url: str | None = Field(default=None, max_length=512)
    contact_email: EmailStr | None = Field(default=None, max_length=255)
    description: str = Field(min_length=1, max_length=4000)
    verification_status: SDGVerificationStatus | None = None

    @field_validator("organization_name", "country", "description")
    @classmethod
    def _validate_required_text(cls, value: str, info: Any) -> str:
        return _require_non_blank(value, info.field_name or "field")

    @field_validator("city")
    @classmethod
    def _clean_city(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @field_validator("website_url")
    @classmethod
    def _validate_website_url(cls, value: str | None) -> str | None:
        return _validate_optional_http_url(value, "website_url")

    @field_validator("contact_email", mode="before")
    @classmethod
    def _normalize_email(cls, value: Any) -> Any:
        return _normalize_optional_email_input(value)


class SDGPartnerUpdate(BaseModel):
    """Partial update payload for an SDG 17 partner profile."""

    organization_name: str | None = Field(default=None, min_length=1, max_length=200)
    sector: SDGSector | None = None
    sdg_focus_area: SDGFocusArea | None = None
    country: str | None = Field(default=None, min_length=1, max_length=100)
    city: str | None = Field(default=None, max_length=120)
    website_url: str | None = Field(default=None, max_length=512)
    contact_email: EmailStr | None = Field(default=None, max_length=255)
    description: str | None = Field(default=None, min_length=1, max_length=4000)
    verification_status: SDGVerificationStatus | None = None

    @field_validator("organization_name", "country", "description")
    @classmethod
    def _validate_optional_required_text(cls, value: str | None, info: Any) -> str | None:
        if value is None:
            return None
        return _require_non_blank(value, info.field_name or "field")

    @field_validator("city")
    @classmethod
    def _clean_city(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @field_validator("website_url")
    @classmethod
    def _validate_website_url(cls, value: str | None) -> str | None:
        return _validate_optional_http_url(value, "website_url")

    @field_validator("contact_email", mode="before")
    @classmethod
    def _normalize_email(cls, value: Any) -> Any:
        return _normalize_optional_email_input(value)

    @model_validator(mode="after")
    def _reject_null_non_nullable_fields(self) -> "SDGPartnerUpdate":
        non_nullable = (
            "organization_name",
            "sector",
            "sdg_focus_area",
            "country",
            "description",
            "verification_status",
        )
        for field_name in non_nullable:
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null.")
        return self


class SDGPartnerResponse(BaseModel):
    """SDG 17 partner directory summary item."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_user_id: int | None
    organization_name: str
    sector: SDGSector
    sdg_focus_area: SDGFocusArea
    country: str
    city: str | None
    website_url: str | None
    contact_email: str | None
    description: str
    verification_status: SDGVerificationStatus
    is_seed_sample: bool
    collaboration_count: int = Field(default=0, ge=0)
    created_at: datetime


class SDGPartnerDetailResponse(SDGPartnerResponse):
    """Detailed SDG 17 partner response including linked collaboration initiatives."""

    collaborations: list[SDGCollaborationResponse] = Field(default_factory=list)


class SDGFacetsResponse(BaseModel):
    """Distinct filter facet values available across SDG 17 partners and collaborations."""

    sectors: list[SDGSector]
    sdg_focus_areas: list[SDGFocusArea]
    countries: list[str]
    verification_statuses: list[SDGVerificationStatus]
    collaboration_types: list[SDGCollaborationType]
    collaboration_statuses: list[SDGCollaborationStatus]


class SDGPartnerListResponse(BaseModel):
    """Paginated SDG 17 partner directory response with facets."""

    items: list[SDGPartnerResponse]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)
    available_facets: SDGFacetsResponse


class SDGCollaborationCreate(BaseModel):
    """Payload for publishing an SDG 17 collaboration initiative or request."""

    partner_id: int | None = Field(default=None, gt=0)
    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(min_length=1, max_length=4000)
    sector: SDGSector
    sdg_focus_area: SDGFocusArea
    collaboration_type: SDGCollaborationType
    region_focus: str = Field(default="India", min_length=1, max_length=160)
    status: SDGCollaborationStatus = "open"
    contact_email: EmailStr | None = Field(default=None, max_length=255)
    external_url: str | None = Field(default=None, max_length=512)

    @field_validator("title", "summary", "region_focus")
    @classmethod
    def _validate_required_text(cls, value: str, info: Any) -> str:
        return _require_non_blank(value, info.field_name or "field")

    @field_validator("external_url")
    @classmethod
    def _validate_external_url(cls, value: str | None) -> str | None:
        return _validate_optional_http_url(value, "external_url")

    @field_validator("contact_email", mode="before")
    @classmethod
    def _normalize_email(cls, value: Any) -> Any:
        return _normalize_optional_email_input(value)


class SDGCollaborationUpdate(BaseModel):
    """Partial update payload for an existing SDG 17 collaboration initiative."""

    partner_id: int | None = Field(default=None, gt=0)
    title: str | None = Field(default=None, min_length=1, max_length=200)
    summary: str | None = Field(default=None, min_length=1, max_length=4000)
    sector: SDGSector | None = None
    sdg_focus_area: SDGFocusArea | None = None
    collaboration_type: SDGCollaborationType | None = None
    region_focus: str | None = Field(default=None, min_length=1, max_length=160)
    status: SDGCollaborationStatus | None = None
    contact_email: EmailStr | None = Field(default=None, max_length=255)
    external_url: str | None = Field(default=None, max_length=512)

    @field_validator("title", "summary", "region_focus")
    @classmethod
    def _validate_optional_required_text(cls, value: str | None, info: Any) -> str | None:
        if value is None:
            return None
        return _require_non_blank(value, info.field_name or "field")

    @field_validator("external_url")
    @classmethod
    def _validate_external_url(cls, value: str | None) -> str | None:
        return _validate_optional_http_url(value, "external_url")

    @field_validator("contact_email", mode="before")
    @classmethod
    def _normalize_email(cls, value: Any) -> Any:
        return _normalize_optional_email_input(value)

    @model_validator(mode="after")
    def _reject_null_non_nullable_fields(self) -> "SDGCollaborationUpdate":
        non_nullable = (
            "title",
            "summary",
            "sector",
            "sdg_focus_area",
            "collaboration_type",
            "region_focus",
            "status",
        )
        for field_name in non_nullable:
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null.")
        return self


class SDGCollaborationListResponse(BaseModel):
    """Paginated SDG 17 collaboration listing response with facets."""

    items: list[SDGCollaborationResponse]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)
    available_facets: SDGFacetsResponse
