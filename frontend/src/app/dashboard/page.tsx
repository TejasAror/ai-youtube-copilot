import type { Metadata } from "next";

import { AuthGuard } from "@/components/auth/auth-guard";
import { DashboardView } from "@/components/dashboard/dashboard-view";

export const metadata: Metadata = {
  title: "Dashboard | AI YouTube Post-Publish Copilot",
};

export default function DashboardPage() {
  return (
    <AuthGuard>
      <DashboardView />
    </AuthGuard>
  );
}