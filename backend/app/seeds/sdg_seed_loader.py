"""Pydantic-validated, idempotent loader for the curated sample SDG 17 Collaboration Hub."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.sdg import (
    SDG_COLLAB_STATUSES,
    SDG_COLLAB_TYPES,
    SDG_FOCUS_AREAS,
    SDG_SECTORS,
    SDG_VERIFICATION_STATUSES,
    SDGCollaboration,
    SDGPartner,
)

DEFAULT_SDG_SEED_PATH = Path(__file__).resolve().parents[2] / "data" / "sdg_partners_seed.json"


def _to_utc_datetime(value: datetime | None) -> datetime | None:
    """Normalize naive or aware timestamps to timezone-aware UTC datetimes."""
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _is_valid_http_url(url: str) -> bool:
    """Return True when url uses an http:// or https:// scheme with a non-empty host."""
    if any(ch.isspace() for ch in url):
        return False
    lower = url.lower()
    if lower.startswith("https://"):
        host_part = url[len("https://") :].split("/", 1)[0]
        return bool(host_part)
    if lower.startswith("http://"):
        host_part = url[len("http://") :].split("/", 1)[0]
        return bool(host_part)
    return False


def _clean_required_text(value: str, field_name: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_name} must not be blank")
    if "VoltPath AI" in cleaned:
        raise ValueError(f"{field_name} must use 'VoltPath' branding, never 'VoltPath AI'")
    return cleaned


def _clean_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if "VoltPath AI" in cleaned:
        raise ValueError("Text fields must use 'VoltPath' branding, never 'VoltPath AI'")
    return cleaned


class SeedSDGPartnerEntry(BaseModel):
    """Curated sample SDG 17 partner profile entry with strict sample-disclosure check."""

    model_config = ConfigDict(extra="forbid")

    organization_name: str = Field(min_length=1, max_length=200)
    sector: str
    sdg_focus_area: str
    country: str = Field(default="India", min_length=1, max_length=100)
    city: str | None = Field(default=None, max_length=120)
    website_url: str | None = Field(default=None, max_length=512)
    contact_email: EmailStr | None = Field(default=None, max_length=255)
    description: str = Field(min_length=1)
    verification_status: str = "pending"
    is_seed_sample: bool = True

    @field_validator("organization_name", "country", "description")
    @classmethod
    def _validate_required_strings(cls, value: str, info) -> str:
        return _clean_required_text(value, info.field_name or "field")

    @field_validator("city")
    @classmethod
    def _validate_optional_city(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @field_validator("sector")
    @classmethod
    def _validate_sector(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned not in SDG_SECTORS:
            raise ValueError(f"Invalid sector {cleaned!r}; expected one of {SDG_SECTORS}")
        return cleaned

    @field_validator("sdg_focus_area")
    @classmethod
    def _validate_focus_area(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned not in SDG_FOCUS_AREAS:
            raise ValueError(
                f"Invalid sdg_focus_area {cleaned!r}; expected one of {SDG_FOCUS_AREAS}"
            )
        return cleaned

    @field_validator("verification_status")
    @classmethod
    def _validate_verification_status(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned not in SDG_VERIFICATION_STATUSES:
            raise ValueError(
                f"Invalid verification_status {cleaned!r}; "
                f"expected one of {SDG_VERIFICATION_STATUSES}"
            )
        return cleaned

    @field_validator("website_url")
    @classmethod
    def _validate_website_url(cls, value: str | None) -> str | None:
        cleaned = _clean_optional_text(value)
        if cleaned is None:
            return None
        if not _is_valid_http_url(cleaned):
            raise ValueError(
                f"website_url must start with http:// or https://, got {cleaned!r}"
            )
        return cleaned

    @model_validator(mode="after")
    def _enforce_sample_flag(self) -> "SeedSDGPartnerEntry":
        if self.is_seed_sample is not True:
            raise ValueError(
                f"Seed SDG partner {self.organization_name!r} must have is_seed_sample=True"
            )
        return self

    def natural_key(self) -> tuple[str, str]:
        """Return the composite natural identifier tuple for idempotent partner upserts."""
        return (self.organization_name, self.country)


class SeedSDGCollaborationEntry(BaseModel):
    """Curated sample SDG 17 collaboration initiative entry."""

    model_config = ConfigDict(extra="forbid")

    partner_organization_name: str | None = Field(default=None, max_length=200)
    partner_country: str | None = Field(default=None, max_length=100)
    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(min_length=1)
    sector: str
    sdg_focus_area: str
    collaboration_type: str
    region_focus: str = Field(default="India", min_length=1, max_length=160)
    status: str = "open"
    contact_email: EmailStr | None = Field(default=None, max_length=255)
    external_url: str | None = Field(default=None, max_length=512)
    is_seed_sample: bool = True

    @field_validator("title", "summary", "region_focus")
    @classmethod
    def _validate_required_strings(cls, value: str, info) -> str:
        return _clean_required_text(value, info.field_name or "field")

    @field_validator("partner_organization_name", "partner_country")
    @classmethod
    def _validate_optional_partner_ref(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @field_validator("sector")
    @classmethod
    def _validate_sector(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned not in SDG_SECTORS:
            raise ValueError(f"Invalid sector {cleaned!r}; expected one of {SDG_SECTORS}")
        return cleaned

    @field_validator("sdg_focus_area")
    @classmethod
    def _validate_focus_area(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned not in SDG_FOCUS_AREAS:
            raise ValueError(
                f"Invalid sdg_focus_area {cleaned!r}; expected one of {SDG_FOCUS_AREAS}"
            )
        return cleaned

    @field_validator("collaboration_type")
    @classmethod
    def _validate_collaboration_type(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned not in SDG_COLLAB_TYPES:
            raise ValueError(
                f"Invalid collaboration_type {cleaned!r}; "
                f"expected one of {SDG_COLLAB_TYPES}"
            )
        return cleaned

    @field_validator("status")
    @classmethod
    def _validate_status(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned not in SDG_COLLAB_STATUSES:
            raise ValueError(
                f"Invalid status {cleaned!r}; expected one of {SDG_COLLAB_STATUSES}"
            )
        return cleaned

    @field_validator("external_url")
    @classmethod
    def _validate_external_url(cls, value: str | None) -> str | None:
        cleaned = _clean_optional_text(value)
        if cleaned is None:
            return None
        if not _is_valid_http_url(cleaned):
            raise ValueError(
                f"external_url must start with http:// or https://, got {cleaned!r}"
            )
        return cleaned

    @model_validator(mode="after")
    def _enforce_sample_flag(self) -> "SeedSDGCollaborationEntry":
        if self.is_seed_sample is not True:
            raise ValueError(
                f"Seed SDG collaboration {self.title!r} must have is_seed_sample=True"
            )
        return self

    def natural_key(self) -> tuple[str, str]:
        """Return the composite natural identifier tuple for idempotent collaboration upserts."""
        return (self.title, self.sector)


class SeedSDGCatalog(BaseModel):
    """Top-level curated sample SDG 17 partner & collaboration catalog."""

    model_config = ConfigDict(extra="forbid")

    version: str = Field(min_length=1)
    verified_at: datetime
    partners: list[SeedSDGPartnerEntry] = Field(min_length=1)
    collaborations: list[SeedSDGCollaborationEntry] = Field(min_length=1)

    @field_validator("verified_at")
    @classmethod
    def _normalize_verified_at(cls, value: datetime) -> datetime:
        normalized = _to_utc_datetime(value)
        assert normalized is not None
        return normalized

    @model_validator(mode="after")
    def _validate_unique_keys_and_partner_links(self) -> "SeedSDGCatalog":
        partner_keys: set[tuple[str, str]] = set()
        partners_by_name: dict[str, list[SeedSDGPartnerEntry]] = {}
        for partner in self.partners:
            key = partner.natural_key()
            if key in partner_keys:
                raise ValueError(f"Duplicate SDG partner natural key in seed catalog: {key}")
            partner_keys.add(key)
            partners_by_name.setdefault(partner.organization_name, []).append(partner)

        collab_keys: set[tuple[str, str]] = set()
        for collab in self.collaborations:
            key = collab.natural_key()
            if key in collab_keys:
                raise ValueError(f"Duplicate SDG collaboration natural key in seed catalog: {key}")
            collab_keys.add(key)

            if collab.partner_organization_name is not None:
                if collab.partner_country is not None:
                    ref_key = (collab.partner_organization_name, collab.partner_country)
                    if ref_key not in partner_keys:
                        raise ValueError(
                            f"Collaboration {collab.title!r} references unknown partner {ref_key}"
                        )
                else:
                    matches = partners_by_name.get(collab.partner_organization_name, [])
                    if len(matches) != 1:
                        raise ValueError(
                            f"Collaboration {collab.title!r} references partner_organization_name="
                            f"{collab.partner_organization_name!r} with {len(matches)} matches"
                        )

        return self


@dataclass(frozen=True)
class SDGSeedSummary:
    """Summary counts returned by seed_sdg_hub."""

    created_partners: int
    updated_partners: int
    total_partners: int
    created_collaborations: int
    updated_collaborations: int
    total_collaborations: int


def load_and_validate_sdg_seed(seed_path: Path | None = None) -> SeedSDGCatalog:
    """Read and strictly validate the curated sample SDG 17 seed JSON file."""
    target_path = seed_path or DEFAULT_SDG_SEED_PATH
    raw_text = target_path.read_text(encoding="utf-8")
    payload = json.loads(raw_text)
    return SeedSDGCatalog.model_validate(payload)


def find_sdg_partner_by_natural_key(
    db: Session,
    *,
    organization_name: str,
    country: str,
) -> SDGPartner | None:
    """Find an existing SDGPartner matching (organization_name, country)."""
    stmt = select(SDGPartner).where(
        SDGPartner.organization_name == organization_name,
        SDGPartner.country == country,
    )
    return db.scalars(stmt).one_or_none()


def find_sdg_collaboration_by_natural_key(
    db: Session,
    *,
    title: str,
    sector: str,
) -> SDGCollaboration | None:
    """Find an existing SDGCollaboration matching (title, sector)."""
    stmt = select(SDGCollaboration).where(
        SDGCollaboration.title == title,
        SDGCollaboration.sector == sector,
    )
    return db.scalars(stmt).one_or_none()


def seed_sdg_hub(
    db: Session,
    seed_path: Path | None = None,
) -> SDGSeedSummary:
    """Validate and idempotently upsert curated sample SDG 17 partners and collaborations."""
    catalog = load_and_validate_sdg_seed(seed_path)

    created_partners = 0
    updated_partners = 0
    created_collaborations = 0
    updated_collaborations = 0

    partners_by_key: dict[tuple[str, str], SDGPartner] = {}
    partners_by_name: dict[str, SDGPartner] = {}

    for entry in catalog.partners:
        partner = find_sdg_partner_by_natural_key(
            db,
            organization_name=entry.organization_name,
            country=entry.country,
        )
        contact_email = str(entry.contact_email) if entry.contact_email is not None else None
        if partner is None:
            partner = SDGPartner(
                owner_user_id=None,
                organization_name=entry.organization_name,
                sector=entry.sector,
                sdg_focus_area=entry.sdg_focus_area,
                country=entry.country,
                city=entry.city,
                website_url=entry.website_url,
                contact_email=contact_email,
                description=entry.description,
                verification_status=entry.verification_status,
                is_seed_sample=True,
            )
            db.add(partner)
            db.flush()
            created_partners += 1
        else:
            partner.sector = entry.sector
            partner.sdg_focus_area = entry.sdg_focus_area
            partner.city = entry.city
            partner.website_url = entry.website_url
            partner.contact_email = contact_email
            partner.description = entry.description
            partner.verification_status = entry.verification_status
            partner.is_seed_sample = True
            updated_partners += 1

        partners_by_key[entry.natural_key()] = partner
        partners_by_name[entry.organization_name] = partner

    for entry in catalog.collaborations:
        linked_partner_id: int | None = None
        if entry.partner_organization_name is not None:
            if entry.partner_country is not None:
                linked_partner = partners_by_key.get(
                    (entry.partner_organization_name, entry.partner_country)
                )
            else:
                linked_partner = partners_by_name.get(entry.partner_organization_name)
            linked_partner_id = linked_partner.id if linked_partner is not None else None

        collab = find_sdg_collaboration_by_natural_key(
            db,
            title=entry.title,
            sector=entry.sector,
        )
        contact_email = str(entry.contact_email) if entry.contact_email is not None else None
        if collab is None:
            collab = SDGCollaboration(
                partner_id=linked_partner_id,
                created_by_user_id=None,
                title=entry.title,
                summary=entry.summary,
                sector=entry.sector,
                sdg_focus_area=entry.sdg_focus_area,
                collaboration_type=entry.collaboration_type,
                region_focus=entry.region_focus,
                status=entry.status,
                contact_email=contact_email,
                external_url=entry.external_url,
                is_seed_sample=True,
            )
            db.add(collab)
            db.flush()
            created_collaborations += 1
        else:
            collab.partner_id = linked_partner_id
            collab.summary = entry.summary
            collab.sdg_focus_area = entry.sdg_focus_area
            collab.collaboration_type = entry.collaboration_type
            collab.region_focus = entry.region_focus
            collab.status = entry.status
            collab.contact_email = contact_email
            collab.external_url = entry.external_url
            collab.is_seed_sample = True
            updated_collaborations += 1

    db.commit()
    total_partners = db.scalar(select(func.count()).select_from(SDGPartner)) or 0
    total_collaborations = db.scalar(select(func.count()).select_from(SDGCollaboration)) or 0
    return SDGSeedSummary(
        created_partners=created_partners,
        updated_partners=updated_partners,
        total_partners=int(total_partners),
        created_collaborations=created_collaborations,
        updated_collaborations=updated_collaborations,
        total_collaborations=int(total_collaborations),
    )


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint to validate and idempotently seed curated SDG 17 hub sample records."""
    parser = argparse.ArgumentParser(
        description="Validate and idempotently seed VoltPath sample SDG 17 partners and collaborations."
    )
    parser.add_argument(
        "--seed-file",
        type=Path,
        default=None,
        help=(
            "Optional path to an SDG 17 seed JSON file "
            "(defaults to backend/data/sdg_partners_seed.json)."
        ),
    )
    args = parser.parse_args(argv)

    with SessionLocal() as db:
        summary = seed_sdg_hub(db, seed_path=args.seed_file)

    print(
        f"SDG_SEED_SUMMARY created_partners={summary.created_partners} "
        f"updated_partners={summary.updated_partners} "
        f"total_partners={summary.total_partners} "
        f"created_collaborations={summary.created_collaborations} "
        f"updated_collaborations={summary.updated_collaborations} "
        f"total_collaborations={summary.total_collaborations}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
