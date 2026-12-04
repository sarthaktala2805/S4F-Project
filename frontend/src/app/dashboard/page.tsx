import type { Metadata } from "next";
import UserDashboardView from "@/components/dashboard/UserDashboardView";

export const metadata: Metadata = {
  title: "User Dashboard — VoltPath",
  description:
    "Manage your VoltPath EV garage, saved routes, logged journeys, and personal energy analytics.",
};

export default function DashboardPage() {
  return <UserDashboardView />;
}
