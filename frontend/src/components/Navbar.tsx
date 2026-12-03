"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";

const NAV_LINKS = [
  { label: "Overview", href: "/#overview" },
  { label: "EV Explorer", href: "/vehicles" },
  { label: "Energy Estimator", href: "/estimate" },
  { label: "Navigate", href: "/navigate" },
  { label: "SDG 17 Hub", href: "/#sdg17-hub" },
] as const;

export default function Navbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const pathname = usePathname() ?? "";

  const isLinkActive = (href: string): boolean => {
    if (href === "/vehicles") {
      return pathname === "/vehicles" || pathname.startsWith("/vehicles/");
    }
    if (href === "/estimate") {
      return pathname === "/estimate" || pathname.startsWith("/estimate/");
    }
    if (href === "/navigate") {
      return pathname === "/navigate" || pathname.startsWith("/navigate/");
    }
    return false;
  };

  return (
    <header className="sticky top-0 z-50 border-b border-slate-800/80 bg-[#050816]/90 backdrop-blur-md">
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8"
      >
        <Link href="/" className="flex items-center gap-3 focus:outline-none">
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

        <div className="hidden items-center gap-6 md:flex">
          {NAV_LINKS.map((item) => {
            const active = isLinkActive(item.href);
            return (
              <Link
                key={item.label}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`text-sm font-medium transition-colors ${
                  active
                    ? "text-cyan-300"
                    : "text-slate-300 hover:text-cyan-300"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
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
          </div>
        </div>
      )}
    </header>
  );
}
