"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogIn, LogOut, Menu, ShieldCheck, User, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

const NAV_LINKS = [
  { label: "Overview", href: "/#overview" },
  { label: "EV Explorer", href: "/vehicles" },
  { label: "Energy Estimator", href: "/estimate" },
  { label: "Navigate", href: "/navigate" },
  { label: "SDG 17 Hub", href: "/sdg-hub" },
] as const;

const ACTIVE_ROUTE_PREFIXES = [
  "/vehicles",
  "/estimate",
  "/navigate",
  "/sdg-hub",
  "/dashboard",
  "/admin",
  "/auth",
] as const;

function isRouteActive(pathname: string, href: string): boolean {
  if (!ACTIVE_ROUTE_PREFIXES.includes(href as (typeof ACTIVE_ROUTE_PREFIXES)[number])) {
    return false;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function Navbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const pathname = usePathname() ?? "";
  const { user, isAuthenticated, logout } = useAuth();
  const isAdmin = isAuthenticated && user?.role === "admin";

  const isLinkActive = (href: string): boolean => isRouteActive(pathname, href);

  const handleSignOut = () => {
    setMobileMenuOpen(false);
    logout();
  };

  return (
    <header className="sticky top-0 z-50 border-b border-slate-800/80 bg-[#050816]/90 backdrop-blur-md">
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8"
      >
        <Link href="/" className="flex shrink-0 items-center gap-3 focus:outline-none">
          <img
            src="/VoltPath_Neon_Emblem.png"
            alt="VoltPath emblem"
            width={40}
            height={40}
            className="h-10 w-10 object-contain"
          />
          <div className="flex flex-col">
            <span className="text-lg font-bold tracking-tight text-slate-50">
              VoltPath
            </span>
            <span className="text-[11px] font-medium tracking-wide text-cyan-300/90">
              Global EV Intelligence
            </span>
          </div>
        </Link>

        <div className="hidden items-center gap-4 md:flex lg:gap-6">
          {NAV_LINKS.map((item) => {
            const active = isLinkActive(item.href);
            return (
              <Link
                key={item.label}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`whitespace-nowrap text-sm font-medium transition-colors ${
                  active
                    ? "text-cyan-300"
                    : "text-slate-300 hover:text-cyan-300"
                }`}
              >
                {item.label}
              </Link>
            );
          })}

          <div className="flex items-center gap-2.5 border-l border-slate-800 pl-4 lg:pl-5">
            {isAuthenticated && user ? (
              <>
                <Link
                  href="/dashboard"
                  aria-current={isLinkActive("/dashboard") ? "page" : undefined}
                  className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors ${
                    isLinkActive("/dashboard")
                      ? "bg-cyan-500/15 text-cyan-300"
                      : "text-slate-200 hover:bg-slate-800/70 hover:text-cyan-300"
                  }`}
                >
                  Dashboard
                </Link>

                {isAdmin && (
                  <Link
                    href="/admin"
                    aria-current={isLinkActive("/admin") ? "page" : undefined}
                    className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-sm font-medium transition-colors ${
                      isLinkActive("/admin")
                        ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                        : "border-amber-500/30 bg-amber-500/10 text-amber-200 hover:border-amber-400/60"
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Admin</span>
                  </Link>
                )}

                <span
                  data-testid="navbar-user-badge"
                  title={`${user.full_name} (${user.role})`}
                  className="inline-flex max-w-[180px] items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/80 px-2.5 py-1 text-xs text-slate-200"
                >
                  <User className="h-3.5 w-3.5 shrink-0 text-cyan-300" aria-hidden="true" />
                  <span className="truncate font-medium">{user.full_name}</span>
                  <span className="shrink-0 rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-cyan-300">
                    {user.role}
                  </span>
                </span>

                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/70 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-rose-500/50 hover:text-rose-200"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
              <Link
                href="/auth"
                aria-current={isLinkActive("/auth") ? "page" : undefined}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-colors ${
                  isLinkActive("/auth")
                    ? "bg-cyan-300 text-slate-950"
                    : "bg-cyan-400 text-slate-950 hover:bg-cyan-300"
                }`}
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign In</span>
              </Link>
            )}
          </div>
        </div>

        <button
          type="button"
          aria-label="Toggle navigation menu"
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-navigation-menu"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className="inline-flex items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/70 p-2 text-slate-200 transition-colors hover:border-cyan-400/60 hover:text-cyan-300 md:hidden"
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </nav>

      {mobileMenuOpen && (
        <div
          id="mobile-navigation-menu"
          data-testid="mobile-navigation-menu"
          className="border-t border-slate-800/80 bg-[#070c21] px-4 py-3 md:hidden"
        >
          <div className="flex flex-col gap-2">
            {NAV_LINKS.map((item) => {
              const active = isLinkActive(item.href);
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? "bg-cyan-500/15 text-cyan-300"
                      : "text-slate-200 hover:bg-slate-800/70 hover:text-cyan-300"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}

            <div className="mt-1 flex flex-col gap-2 border-t border-slate-800/80 pt-3">
              {isAuthenticated && user ? (
                <>
                  <div
                    data-testid="mobile-navbar-user-badge"
                    className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs text-slate-200"
                  >
                    <span className="truncate font-medium">{user.full_name}</span>
                    <span className="rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-cyan-300">
                      {user.role}
                    </span>
                  </div>

                  <Link
                    href="/dashboard"
                    aria-current={isLinkActive("/dashboard") ? "page" : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                      isLinkActive("/dashboard")
                        ? "bg-cyan-500/15 text-cyan-300"
                        : "text-slate-200 hover:bg-slate-800/70 hover:text-cyan-300"
                    }`}
                  >
                    Dashboard
                  </Link>

                  {isAdmin && (
                    <Link
                      href="/admin"
                      aria-current={isLinkActive("/admin") ? "page" : undefined}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                        isLinkActive("/admin")
                          ? "bg-amber-500/20 text-amber-200"
                          : "text-amber-200 hover:bg-amber-500/10"
                      }`}
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>Admin</span>
                    </Link>
                  )}

                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-rose-500/50 hover:text-rose-200"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>Sign Out</span>
                  </button>
                </>
              ) : (
                <Link
                  href="/auth"
                  aria-current={isLinkActive("/auth") ? "page" : undefined}
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md bg-cyan-400 px-3 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-300"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Sign In</span>
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
