"""Pydantic v2 schemas for authentication and user identity payloads."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

UserRole = Literal["user", "partner", "admin"]


class RegisterRequest(BaseModel):
    """Payload for registering a new user or partner account."""

    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=1, max_length=255)
    role: UserRole = "user"

    @field_validator("full_name")
    @classmethod
    def _validate_non_blank_full_name(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Full name must not be blank")
        return stripped


class LoginRequest(BaseModel):
    """Payload for authenticating an existing account with email and password."""

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserResponse(BaseModel):
    """Public user profile representation excluding sensitive credentials."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    full_name: str
    role: UserRole
    is_active: bool
    created_at: datetime


class TokenResponse(BaseModel):
    """Bearer JWT authentication response with public user profile."""

    access_token: str
    token_type: str = "bearer"
    user: UserResponse
