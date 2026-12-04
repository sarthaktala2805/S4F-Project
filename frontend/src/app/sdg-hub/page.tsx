import type { Metadata } from "next";
import SdgHubView from "@/components/sdg/SdgHubView";

export const metadata: Metadata = {
  title: "SDG 17 Collaboration Hub — VoltPath",
  description:
    "Connect with EV manufacturers, charging providers, universities, research institutes, and renewable energy organizations on the VoltPath SDG 17 Collaboration Hub.",
};

export default function SdgHubPage() {
  return <SdgHubView />;
}
