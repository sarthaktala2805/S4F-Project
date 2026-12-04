import type { Metadata } from "next";
import AdminConsoleView from "@/components/admin/AdminConsoleView";

export const metadata: Metadata = {
  title: "Admin Console — VoltPath",
  description:
    "Role-protected VoltPath governance console for EV provenance, India charging stations, SDG 17 partner verification, community reports, and empirical ML model inspection.",
};

export default function AdminPage() {
  return <AdminConsoleView />;
}
