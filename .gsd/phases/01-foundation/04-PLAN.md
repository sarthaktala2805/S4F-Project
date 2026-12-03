---
phase: 1
plan: 04
wave: 3
depends_on: ["03"]
files_modified:
  - backend/app/core/security.py
  - backend/app/schemas/auth.py
  - backend/app/api/deps.py
  - backend/app/api/v1/auth.py
  - backend/app/main.py
  - backend/tests/test_auth.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Users can register at POST /auth/register (default role 'user', optional 'partner'; 'admin' self-registration rejected with 403)"
    - "Users can log in at POST /auth/login with email + password and receive a valid role-scoped Bearer JWT"
    - "GET /auth/me returns the authenticated user's profile and role without password_hash, and rejects missing/invalid/expired/tampered JWTs with 401"
    - "Role-based dependency require_roles enforces access control across 'user', 'partner', and 'admin' roles (403 on insufficient role)"
    - "Positive, negative, and RBAC integration tests run against a real migrated SQLite DB and FastAPI TestClient and pass"
  artifacts:
    - path: "backend/app/core/security.py"
      provides: "Password hashing (pwdlib Argon2) and HS256 JWT creation/verification (PyJWT)"
    - path: "backend/app/schemas/auth.py"
      provides: "Pydantic v2 auth request/response schemas excluding password_hash"
    - path: "backend/app/api/deps.py"
      provides: "get_current_user, get_current_active_user, and require_roles FastAPI dependencies"
    - path: "backend/app/api/v1/auth.py"
      provides: "POST /register, POST /login, and GET /me endpoints"
    - path: "backend/app/main.py"
      provides: "FastAPI app mounting auth router at /auth and /api/v1/auth"
    - path: "backend/tests/test_auth.py"
      provides: "Real integration and negative tests for registration, login, /me, JWT tampering/expiry, and role authorization"
  key_links:
    - from: "backend/app/api/v1/auth.py"
      to: "backend/app/models/user.py"
      via: "SQLAlchemy queries creating and fetching User records"
    - from: "backend/app/api/deps.py"
      to: "backend/app/core/security.py"
      via: "decode_access_token verifying JWT signature, expiry, and sub claim"
    - from: "backend/app/main.py"
      to: "backend/app/api/v1/auth.py"
      via: "app.include_router(auth_router, prefix='/auth') and versioned alias '/api/v1/auth'"
---

# Plan 1.04: JWT Authentication, Role-Based Access & Integration Tests

## Objective
Implement secure password hashing, JWT creation/verification, role-based access dependencies (`user`, `partner`, `admin`), and the `/auth/register`, `/auth/login`, and `/auth/me` endpoints wired into FastAPI for Milestone 1B. Verify all positive flows, negative security boundaries, and RBAC enforcement with real integration tests against a migrated SQLite database.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/ROADMAP.md
- backend/app/core/config.py
- backend/app/db/session.py
- backend/app/models/user.py
- backend/app/main.py

## Tasks

<task type="auto">
  <name>Implement security utilities (password hashing + JWT) and Pydantic auth schemas</name>
  <files>
    backend/app/core/security.py
    backend/app/schemas/auth.py
  </files>
  <action>
    Create password hashing, JWT token utilities, and validated auth request/response Pydantic schemas.

    Steps:
    1. Create `backend/app/core/security.py`:
       - Configure `password_hash = PasswordHash.recommended()` from `pwdlib` (Argon2id, Python 3.14 compatible without legacy `crypt` module).
       - Implement `hash_password(password: str) -> str` and `verify_password(plain_password: str, hashed_password: str) -> bool`.
       - Implement `create_access_token(subject: str | int, role: str, email: str, expires_delta: timedelta | None = None) -> str` using `jwt.encode` (`PyJWT`) with `settings.SECRET_KEY` and `settings.ALGORITHM` (`HS256`):
         - Set `"sub": str(subject)` (RFC 7519 string requirement), `"role": role`, `"email": email`, `"iat": now`, and `"exp": now + delta` using timezone-aware `datetime.now(timezone.utc)`.
       - Implement `decode_access_token(token: str) -> dict[str, Any]` calling `jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])` and raising `jwt.InvalidTokenError` on invalid/expired/tampered tokens or missing `"sub"`.
    2. Create `backend/app/schemas/auth.py`:
       - `UserRole = Literal["user", "partner", "admin"]`
       - `RegisterRequest`: `email: EmailStr`, `password: str = Field(min_length=8, max_length=128)`, `full_name: str = Field(min_length=1, max_length=255)`, `role: UserRole = "user"`.
       - `LoginRequest`: `email: EmailStr`, `password: str = Field(min_length=1, max_length=128)`.
       - `UserResponse`: `model_config = ConfigDict(from_attributes=True)`, fields `id: int`, `email: EmailStr`, `full_name: str`, `role: UserRole`, `is_active: bool`, `created_at: datetime` (never exposes `password_hash`).
       - `TokenResponse`: `access_token: str`, `token_type: str = "bearer"`, `user: UserResponse`.

    AVOID: Using deprecated `datetime.utcnow()` or passing integer `sub` directly to JWT `"sub"` claim.
    AVOID: Returning `password_hash` in any response schema.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.core.security import hash_password, verify_password, create_access_token, decode_access_token; h = hash_password('VoltPath#2026'); assert h != 'VoltPath#2026' and verify_password('VoltPath#2026', h) and not verify_password('wrong', h); tok = create_access_token(42, 'partner', 'p@example.com'); claims = decode_access_token(tok); assert claims['sub'] == '42' and claims['role'] == 'partner'; print('SECURITY_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    Password hashing, verification, and HS256 JWT encode/decode utilities work with timezone-aware expiry and validated Pydantic v2 schemas.
  </done>
</task>

<task type="auto">
  <name>Implement JWT/RBAC dependencies and /auth/register, /auth/login, /auth/me endpoints</name>
  <files>
    backend/app/api/deps.py
    backend/app/api/v1/auth.py
    backend/app/main.py
  </files>
  <action>
    Implement FastAPI auth dependencies and the `/auth/register`, `/auth/login`, `/auth/me` routes, and mount them onto `app`.

    Steps:
    1. Create `backend/app/api/deps.py`:
       - Instantiate `bearer_scheme = HTTPBearer(auto_error=False)` (so missing Authorization headers return `401 Unauthorized` with `WWW-Authenticate: Bearer`, not `403`).
       - Implement `get_current_user(credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme), db: Session = Depends(get_db)) -> User`:
         - If missing credentials or non-bearer scheme -> raise `401`.
         - Decode JWT via `decode_access_token`; on `InvalidTokenError` or non-integer `sub` -> raise `401`.
         - Query `User` by `id == int(sub)`; if not found -> raise `401`.
         - If `not user.is_active` -> raise `403` (`"Inactive user account"`).
       - Implement `require_roles(*allowed_roles: str)` returning a FastAPI dependency that depends on `get_current_user` and raises `403 Forbidden` if `current_user.role not in allowed_roles`, otherwise returns `current_user`.
    2. Create `backend/app/api/v1/auth.py` with `router = APIRouter()`:
       - `POST /register` (`status_code=201`, `response_model=TokenResponse`):
         - Reject `payload.role == "admin"` immediately with `403 Forbidden` (`"Admin role cannot be self-assigned during registration"`).
         - Normalize email (`payload.email.strip().lower()`).
         - Check existing `User` with normalized email; if found -> raise `409 Conflict` (`"An account with this email already exists"`).
         - Create `User(email=normalized_email, password_hash=hash_password(payload.password), full_name=payload.full_name.strip(), role=payload.role, is_active=True)`, commit, refresh, issue JWT via `create_access_token`, and return `TokenResponse`.
       - `POST /login` (`response_model=TokenResponse`):
         - Normalize email, query `User`.
         - If user missing or `not verify_password(payload.password, user.password_hash)` -> raise `401 Unauthorized` (`"Invalid email or password"`).
         - If `not user.is_active` -> raise `403 Forbidden` (`"Inactive user account"`).
         - Issue JWT via `create_access_token(user.id, user.role, user.email)` and return `TokenResponse`.
       - `GET /me` (`response_model=UserResponse`):
         - Depends on `get_current_user` and returns the authenticated user profile.
    3. Update `backend/app/main.py` to mount `auth_router`:
       - `app.include_router(auth_router, prefix="/auth", tags=["auth"])`
       - `app.include_router(auth_router, prefix="/api/v1/auth", tags=["auth-v1"], include_in_schema=False)` so both `/auth/*` (Milestone 1B spec) and `/api/v1/auth/*` work cleanly.

    AVOID: Allowing self-registration with `role="admin"` (privilege escalation), using `HTTPBearer(auto_error=True)` (which causes FastAPI to return 403 instead of 401 when unauthenticated), or leaking distinct error messages for "email not found" vs "wrong password".
    USE: Normalized lowercase emails, uniform `401` on bad credentials, and `403` on blocked privilege escalation or insufficient role.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.main import app; paths = {r.path for r in app.routes}; assert {'/health', '/auth/register', '/auth/login', '/auth/me'}.issubset(paths), paths; print('AUTH_ROUTES_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `/auth/register`, `/auth/login`, `/auth/me` (and `/api/v1/auth/*` aliases) are mounted on the FastAPI app with `get_current_user` and `require_roles` dependencies.
  </done>
</task>

<task type="auto">
  <name>Write and run real integration and negative tests for auth, JWTs, and RBAC</name>
  <files>
    backend/tests/test_auth.py
  </files>
  <action>
    Write comprehensive positive, negative, and RBAC integration tests exercising the real FastAPI app, real security/JWT helpers, and an isolated Alembic-migrated SQLite database per test.

    Steps:
    1. Create `backend/tests/test_auth.py` with a local fixture that creates a fresh `tmp_path` SQLite DB, applies Alembic `upgrade("head")` (so tests prove the real migration schema matches the auth layer!), overrides `get_db` on `app` (clearing `app.dependency_overrides.clear()` in teardown), and yields a `TestClient(app)`. For RBAC route tests, build a lightweight test-only `FastAPI()` instance inside `test_auth.py` overriding `get_db` and mounting `auth_router` alongside test routes protected by the real `Depends(require_roles("partner", "admin"))` and `Depends(require_roles("admin"))` dependencies so production `app.routes` stays unmodified.
    2. Include positive tests:
       - Register default `user` via `POST /auth/register` -> `201`, response includes `access_token`, `token_type == "bearer"`, `user.role == "user"`, `"password_hash"` absent from JSON, DB row has hashed password != plaintext, and `GET /auth/me` with Bearer token returns `200` with matching user.
       - Register `partner` via `POST /auth/register` (`role="partner"`), then log in via `POST /auth/login` with case-variant email (`Partner@Example.COM`) -> `200`, JWT claims contain `sub == str(user.id)` and `role == "partner"`, and `GET /auth/me` returns `role == "partner"`.
       - Seed an `admin` user directly in the test DB, log in via `POST /auth/login` -> `200` with `role == "admin"` JWT, and `GET /auth/me` returns `role == "admin"`.
    3. Include negative & security boundary tests:
       - Duplicate email registration (exact and mixed-case) -> `409`.
       - Self-registering with `role="admin"` -> `403`, and verify no admin user row was persisted.
       - Invalid role (`role="superuser"`) or weak password (`"short"`) -> `422`.
       - Wrong password or unknown email on `POST /auth/login` -> `401`.
       - Deactivated user (`is_active=False`) on `POST /auth/login` and `GET /auth/me` -> `403`.
       - `GET /auth/me` with missing Authorization header -> `401`.
       - `GET /auth/me` with malformed Bearer token, wrong-secret signed JWT, or expired JWT (`exp` in the past) -> `401`.
       - RBAC enforcement via `require_roles`: `user` token gets `403` on partner-only and admin-only routes; `partner` token gets `200` on partner-or-admin route and `403` on admin-only route; `admin` token gets `200` on admin-only route; unauthenticated request gets `401`.
    4. Run the entire backend `pytest` suite (`backend/tests`) to confirm all 1A + 1B tests pass together with zero regressions.

    AVOID: Mocking `verify_password`, `create_access_token`, `decode_access_token`, or database sessions; every test must exercise real hashing, real JWT signing/validation, and real SQLite queries on the migrated schema.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    Full `backend/tests` suite (`test_health.py`, `test_migrations_and_models.py`, `test_auth.py`) passes 100% with real migrated DB, real JWT cryptography, and all negative/RBAC scenarios verified.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `POST /auth/register` creates `user` / `partner` accounts, blocks `admin` self-registration (`403`), and rejects duplicate emails (`409`)
- [ ] `POST /auth/login` verifies password hashes and issues role-scoped HS256 JWTs (`401` on invalid credentials)
- [ ] `GET /auth/me` returns current user without `password_hash` and rejects missing/expired/invalid tokens with `401`
- [ ] `require_roles` enforces `user`, `partner`, and `admin` boundaries (`403` on unauthorized role)
- [ ] Full backend `pytest` suite passes without mocked auth/DB shortcuts

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1
- [ ] Must-haves confirmed
- [ ] No regressions in tests
