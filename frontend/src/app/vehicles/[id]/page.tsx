import type { Metadata } from "next";
import VehicleDetailView from "@/components/vehicles/VehicleDetailView";

export const metadata: Metadata = {
  title: "Vehicle Specifications & Provenance — VoltPath",
  description:
    "Inspect full electric vehicle specifications, 3D model fallback status, and per-field source citations in VoltPath.",
};

export default async function VehicleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <VehicleDetailView vehicleId={id} />;
}
