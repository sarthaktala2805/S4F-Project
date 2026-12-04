"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Compass,
  Globe2,
  LayoutDashboard,
  LogIn,
  LogOut,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { ApiError } from "@/lib/vehiclesApi";
import type { SelfRegisterRole, UserRole } from "@/types/auth";

export interface AuthViewProps {
  initialMode?: "login" | "register";
}

interface RoleOption {
  value: SelfRegisterRole;
  label: string;
  description: string;
}

const SELF_REGISTER_ROLE_OPTIONS: ReadonlyArray<RoleOption> = [
  {
    value: "user",
    label: "EV Driver / Fleet User",
    description: "Manage garage EVs, saved routes, and personal trip energy analytics.",
  },
  {
    value: "partner",
    label: "SDG 17 Partner / Researcher",
    description: "Publish organization profiles and open mobility research collaborations.",
  },
];

const ROLE_DISPLAY_LABELS: Record<UserRole, string> = {
  user: "EV Driver / Fleet User",
  partner: "SDG 17 Partner / Researcher",
  admin: "Platform Administrator",
};

export function resolveSafeNextPath(rawNext: string | null | undefined): string {
  if (!rawNext) {
    return "/dashboard";
  }
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    /[\r\n]/.test(trimmed)
  ) {
    return "/dashboard";
  }
  return trimmed;
}

export default function AuthView({ initialMode = "login" }: AuthViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading, isAuthenticated, login, register, logout } = useAuth();

  const queryMode = searchParams?.get("mode");
  const resolvedMode: "login" | "register" =
    queryMode === "register"
      ? "register"
      : queryMode === "login"
        ? "login"
        : initialMode;

  const safeNextPath = resolveSafeNextPath(searchParams?.get("next"));

  const [mode, setMode] = useState<"login" | "register">(resolvedMode);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  const [fullName, setFullName] = useState("");
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [role, setRole] = useState<SelfRegisterRole>("user");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setMode(resolvedMode);
  }, [resolvedMode]);

  const handleTabChange = (nextMode: "login" | "register") => {
    setMode(nextMode);
    setErrorMessage(null);
  };

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = loginEmail.trim();
    if (!trimmedEmail || !loginPassword) {
      setErrorMessage("Please enter both your email address and password.");
      return;
    }

    setIsSubmitting(true);
    try {
      const profile = await login({
        email: trimmedEmail,
        password: loginPassword,
      });

      if (!profile) {
        setErrorMessage("Authentication provider is unavailable. Please try again.");
        return;
      }

      setLoginPassword("");
      router.push(safeNextPath);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setErrorMessage(err.detail);
      } else if (err instanceof Error && err.message.trim().length > 0) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage("Unable to sign in. Please verify your credentials.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedName = fullName.trim();
    const trimmedEmail = registerEmail.trim();

    if (!trimmedName) {
      setErrorMessage("Full name is required.");
      return;
    }
    if (!trimmedEmail) {
      setErrorMessage("Email address is required.");
      return;
    }
    if (registerPassword.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      return;
    }

    setIsSubmitting(true);
    try {
      const profile = await register({
        full_name: trimmedName,
        email: trimmedEmail,
        password: registerPassword,
        role,
      });

      if (!profile) {
        setErrorMessage("Authentication provider is unavailable. Please try again.");
        return;
      }

      setRegisterPassword("");
      router.push(safeNextPath);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setErrorMessage(err.detail);
      } else if (err instanceof Error && err.message.trim().length > 0) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage("Unable to create account. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(34,211,238,0.14),transparent_42%),radial-gradient(circle_at_bottom_right,rgba(14,165,233,0.12),transparent_45%)]"
      />
      <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:px-8 lg:py-16">
        <div className="space-y-6">
          <div className="inline-flex items-center gap-3 rounded-2xl border border-cyan-500/30 bg-slate-900/80 px-4 py-2.5 shadow-lg shadow-cyan-950/20">
            <img
              src="/VoltPath_Neon_Emblem.png"
              alt="VoltPath emblem"
              width={44}
              height={44}
              className="h-11 w-11 object-contain"
            />
            <div>
              <p className="text-base font-bold tracking-tight text-slate-50">
                VoltPath
              </p>
              <p className="text-xs font-medium text-cyan-300">
                Global EV Intelligence &amp; India Smart Navigation
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-50 sm:text-4xl">
              {mode === "login"
                ? "Sign in to your VoltPath workspace"
                : "Join the VoltPath mobility ecosystem"}
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
              Access your personal EV garage, save physics and real-data ML trip
              energy estimates, collaborate across the SDG 17 Hub, and navigate India
              in interactive 2D and 3D.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-cyan-300">
                <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                <span>Driver &amp; Fleet Dashboard</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Track saved EVs, battery SoC profiles, routes, and journey logs.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-cyan-300">
                <Globe2 className="h-4 w-4" aria-hidden="true" />
                <span>SDG 17 Collaboration Hub</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Connect OEMs, charging networks, universities, and researchers.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
            <Link
              href="/vehicles"
              className="inline-flex items-center gap-1.5 font-medium text-slate-300 transition-colors hover:text-cyan-300"
            >
              <span>Browse Global EV Explorer</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <Link
              href="/navigate"
              className="inline-flex items-center gap-1.5 font-medium text-slate-300 transition-colors hover:text-cyan-300"
            >
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open 2D/3D Navigation</span>
            </Link>
          </div>
        </div>

        <div className="rounded-3xl border border-slate-800/80 bg-slate-900/75 p-6 shadow-2xl shadow-cyan-950/20 backdrop-blur sm:p-8">
          {isLoading ? (
            <div
              role="status"
              aria-busy="true"
              className="space-y-4 py-10 text-center"
            >
              <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-cyan-400/30 border-t-cyan-400" />
              <p className="text-sm font-medium text-slate-300">
                Verifying your VoltPath session...
              </p>
            </div>
          ) : isAuthenticated && user ? (
            <div className="space-y-6" data-testid="authenticated-status-card">
              <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Active Session</span>
                  </div>
                  <h2 className="text-xl font-bold text-slate-50">
                    {user.full_name}
                  </h2>
                  <p className="text-sm text-slate-400">{user.email}</p>
                </div>
                <span className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-cyan-300">
                  {user.role}
                </span>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300">
                <p className="font-medium text-slate-200">
                  Account Role: {ROLE_DISPLAY_LABELS[user.role]}
                </p>
                <p className="mt-1 text-slate-400">
                  Signed in with a verified JWT session. Choose where you want to
                  continue in VoltPath.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Link
                  href="/dashboard"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-300"
                >
                  <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                  <span>User Dashboard</span>
                </Link>
                <Link
                  href="/sdg-hub"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2.5 text-sm font-semibold text-slate-100 transition-colors hover:border-cyan-400/60 hover:text-cyan-300"
                >
                  <Globe2 className="h-4 w-4" aria-hidden="true" />
                  <span>SDG 17 Hub</span>
                </Link>
                {user.role === "admin" && (
                  <Link
                    href="/admin"
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm font-semibold text-amber-200 transition-colors hover:bg-amber-500/20 sm:col-span-2"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>Admin Console</span>
                  </Link>
                )}
              </div>

              <button
                type="button"
                onClick={logout}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700/80 bg-slate-950/70 px-4 py-2.5 text-sm font-medium text-slate-300 transition-colors hover:border-rose-500/50 hover:text-rose-200"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-800 bg-slate-950/70 p-1.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "login"}
                  onClick={() => handleTabChange("login")}
                  className={`inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${
                    mode === "login"
                      ? "bg-cyan-400 text-slate-950 shadow-sm"
                      : "text-slate-300 hover:text-cyan-300"
                  }`}
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Sign In</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "register"}
                  onClick={() => handleTabChange("register")}
                  className={`inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${
                    mode === "register"
                      ? "bg-cyan-400 text-slate-950 shadow-sm"
                      : "text-slate-300 hover:text-cyan-300"
                  }`}
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  <span>Create Account</span>
                </button>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-sm text-rose-200"
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-rose-400"
                    aria-hidden="true"
                  />
                  <span>{errorMessage}</span>
                </div>
              )}

              {mode === "login" ? (
                <form
                  onSubmit={handleLoginSubmit}
                  className="space-y-4"
                  noValidate
                >
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-login-email"
                      className="block text-sm font-medium text-slate-200"
                    >
                      Email Address
                    </label>
                    <input
                      id="auth-login-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={loginEmail}
                      onChange={(event) => setLoginEmail(event.target.value)}
                      placeholder="you@voltpath.org"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition-colors focus:border-cyan-400 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-login-password"
                      className="block text-sm font-medium text-slate-200"
                    >
                      Password
                    </label>
                    <input
                      id="auth-login-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={loginPassword}
                      onChange={(event) => setLoginPassword(event.target.value)}
                      placeholder="Enter your password"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition-colors focus:border-cyan-400 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {isSubmitting ? "Signing in to VoltPath..." : "Sign In to VoltPath"}
                    </span>
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={handleRegisterSubmit}
                  className="space-y-4"
                  noValidate
                >
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-register-fullname"
                      className="block text-sm font-medium text-slate-200"
                    >
                      Full Name
                    </label>
                    <input
                      id="auth-register-fullname"
                      type="text"
                      autoComplete="name"
                      required
                      value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                      placeholder="Ananya Sharma"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition-colors focus:border-cyan-400 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-register-email"
                      className="block text-sm font-medium text-slate-200"
                    >
                      Email Address
                    </label>
                    <input
                      id="auth-register-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={registerEmail}
                      onChange={(event) => setRegisterEmail(event.target.value)}
                      placeholder="partner@voltpath.org"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition-colors focus:border-cyan-400 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-register-password"
                      className="block text-sm font-medium text-slate-200"
                    >
                      Password
                    </label>
                    <input
                      id="auth-register-password"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      required
                      value={registerPassword}
                      onChange={(event) => setRegisterPassword(event.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition-colors focus:border-cyan-400 focus:outline-none"
                    />
                  </div>

                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium text-slate-200">
                      Account Role
                    </legend>
                    <div className="grid gap-2.5">
                      {SELF_REGISTER_ROLE_OPTIONS.map((option) => {
                        const selected = role === option.value;
                        return (
                          <label
                            key={option.value}
                            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                              selected
                                ? "border-cyan-400/70 bg-cyan-500/10"
                                : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                            }`}
                          >
                            <input
                              type="radio"
                              name="role"
                              value={option.value}
                              checked={selected}
                              onChange={() => setRole(option.value)}
                              className="mt-1 h-4 w-4 accent-cyan-400"
                            />
                            <span className="space-y-0.5">
                              <span className="block text-sm font-semibold text-slate-100">
                                {option.label}
                              </span>
                              <span className="block text-xs text-slate-400">
                                {option.description}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    <p className="text-xs text-slate-400">
                      Admin accounts are provisioned via CLI/platform governance and
                      cannot be self-registered.
                    </p>
                  </fieldset>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {isSubmitting
                        ? "Creating VoltPath Account..."
                        : "Create VoltPath Account"}
                    </span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
