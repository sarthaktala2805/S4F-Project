import type { Metadata } from "next";
import VehicleExplorerView from "@/components/vehicles/VehicleExplorerView";

export const metadata: Metadata = {
  title: "Global EV Explorer — VoltPath",
  description:
    "Explore electric vehicles worldwide across all 8 categories with strict per-specification provenance, zero invented specs, and side-by-side comparisons.",
};

export default function VehiclesPage() {
  return <VehicleExplorerView />;
}
