import type { Metadata } from "next";
import { Suspense } from "react";
import AuthView from "@/components/auth/AuthView";

export const metadata: Metadata = {
  title: "Create Account — VoltPath",
  description:
    "Create a VoltPath EV driver, fleet operator, or SDG 17 partner account.",
};

function RegisterPageFallback() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <div
        role="status"
        aria-busy="true"
        className="space-y-4 rounded-3xl border border-slate-800/80 bg-slate-900/40 p-8"
      >
        <div className="h-6 w-52 animate-pulse rounded bg-slate-800" />
        <div className="h-80 w-full animate-pulse rounded-2xl bg-slate-800/60" />
        <span className="sr-only">Loading VoltPath registration...</span>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<RegisterPageFallback />}>
      <AuthView initialMode="register" />
    </Suspense>
  );
}
