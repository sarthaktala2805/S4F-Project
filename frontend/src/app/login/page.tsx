import type { Metadata } from "next";
import { Suspense } from "react";
import AuthView from "@/components/auth/AuthView";

export const metadata: Metadata = {
  title: "Sign In — VoltPath",
  description:
    "Sign in to VoltPath to manage your EV garage, saved routes, and SDG 17 collaborations.",
};

function LoginPageFallback() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <div
        role="status"
        aria-busy="true"
        className="space-y-4 rounded-3xl border border-slate-800/80 bg-slate-900/40 p-8"
      >
        <div className="h-6 w-48 animate-pulse rounded bg-slate-800" />
        <div className="h-80 w-full animate-pulse rounded-2xl bg-slate-800/60" />
        <span className="sr-only">Loading VoltPath sign in...</span>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoginPageFallback />}>
      <AuthView initialMode="login" />
    </Suspense>
  );
}
