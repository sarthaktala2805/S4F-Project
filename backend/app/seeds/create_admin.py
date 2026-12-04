"""Safe CLI utility to bootstrap or promote a VoltPath admin account without hardcoded secrets."""

from __future__ import annotations

import argparse
from collections.abc import Sequence
import os
import sys

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models.user import User

ADMIN_PASSWORD_ENV_VAR = "VOLTPATH_ADMIN_PASSWORD"
MIN_ADMIN_PASSWORD_LEN = 8
RECOMMENDED_ADMIN_PASSWORD_LEN = 12


def _normalize_email(email: str) -> str:
    cleaned = email.strip().lower()
    if not cleaned or "@" not in cleaned or cleaned.startswith("@") or cleaned.endswith("@"):
        raise ValueError(f"Invalid email address: {email!r}")
    return cleaned


def upsert_admin_user(
    db: Session,
    *,
    email: str,
    password: str,
    full_name: str,
    promote_existing: bool = True,
) -> User:
    """Create a new admin user or update/promote an existing user to role='admin'."""
    normalized_email = _normalize_email(email)
    cleaned_name = full_name.strip()
    if not cleaned_name:
        raise ValueError("full_name must not be blank.")
    if len(password) < MIN_ADMIN_PASSWORD_LEN or len(password) > 128:
        raise ValueError(
            f"Admin password must be between {MIN_ADMIN_PASSWORD_LEN} and 128 characters "
            f"({RECOMMENDED_ADMIN_PASSWORD_LEN}+ characters recommended)."
        )

    existing = db.scalar(select(User).where(User.email == normalized_email))
    password_digest = hash_password(password)

    if existing is None:
        user = User(
            email=normalized_email,
            password_hash=password_digest,
            full_name=cleaned_name,
            role="admin",
            is_active=True,
        )
        db.add(user)
    else:
        if existing.role != "admin" and not promote_existing:
            raise ValueError(
                f"Account '{normalized_email}' already exists with role='{existing.role}'. "
                "Pass --promote (or promote_existing=True) to promote it to 'admin'."
            )
        existing.password_hash = password_digest
        existing.full_name = cleaned_name
        existing.role = "admin"
        existing.is_active = True
        user = existing

    db.commit()
    db.refresh(user)
    return user


def _build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Create or promote a VoltPath administrator account. Never commits default credentials; "
            f"requires --password or {ADMIN_PASSWORD_ENV_VAR} (12+ chars recommended, min 8)."
        )
    )
    parser.add_argument(
        "--email",
        required=True,
        help="Administrator email address.",
    )
    parser.add_argument(
        "--password",
        default=None,
        help=(
            f"Administrator password (min {MIN_ADMIN_PASSWORD_LEN} chars, "
            f"{RECOMMENDED_ADMIN_PASSWORD_LEN}+ recommended). Defaults to {ADMIN_PASSWORD_ENV_VAR} env var."
        ),
    )
    parser.add_argument(
        "--full-name",
        default="VoltPath Administrator",
        help="Full name for the administrator profile (default: 'VoltPath Administrator').",
    )
    parser.add_argument(
        "--promote",
        action="store_true",
        default=False,
        help="Promote an existing non-admin account with this email to role='admin'.",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint for bootstrapping or promoting a local VoltPath admin account."""
    parser = _build_arg_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)

    resolved_password = args.password if args.password is not None else os.environ.get(ADMIN_PASSWORD_ENV_VAR)
    if not resolved_password:
        print(
            f"Error: Admin password is required via --password or {ADMIN_PASSWORD_ENV_VAR}.",
            file=sys.stderr,
        )
        return 2

    if len(resolved_password) < RECOMMENDED_ADMIN_PASSWORD_LEN:
        print(
            f"Notice: Admin password is under {RECOMMENDED_ADMIN_PASSWORD_LEN} characters; "
            f"a password of at least {RECOMMENDED_ADMIN_PASSWORD_LEN} characters is recommended.",
            file=sys.stderr,
        )

    try:
        with SessionLocal() as db:
            user = upsert_admin_user(
                db,
                email=args.email,
                password=resolved_password,
                full_name=args.full_name,
                promote_existing=args.promote,
            )
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    print(
        f"ADMIN_USER_UPSERTED id={user.id} email={user.email} "
        f"role={user.role} is_active={user.is_active}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
