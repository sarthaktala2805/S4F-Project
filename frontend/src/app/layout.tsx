import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import Navbar from "@/components/Navbar";
import { AuthProvider } from "@/context/AuthContext";

export const metadata: Metadata = {
  title: "VoltPath — Global EV Intelligence & Smart Navigation",
  description:
    "VoltPath combines verified global EV provenance, physics and real-data ML energy estimation, India static charging discovery, and 2D/3D smart navigation.",
  icons: {
    icon: "/VoltPath_Neon_Emblem.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col bg-[#050816] text-slate-50 antialiased">
        <AuthProvider>
          <Navbar />
          <main className="flex-1">{children}</main>
          <footer className="border-t border-slate-800/80 bg-[#040612] py-8 text-sm text-slate-400">
            <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
              <div className="flex items-center gap-2 font-semibold text-slate-200">
                <span>VoltPath</span>
                <span className="text-slate-600">•</span>
                <span className="font-normal text-slate-400">
                  Open-Source EV Intelligence &amp; India 2D/3D Navigation
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Open-data transparency: EV specs carry per-field provenance, ML metrics use held-out real telemetry only, and static charger records remain separated from verified live availability.
              </p>
            </div>
          </footer>
        </AuthProvider>
      </body>
    </html>
  );
}
