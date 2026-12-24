import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportsPage } from "@/components/business/reportsPage";

export const metadata: Metadata = { title: "Reports · dYna Business" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ReportsPage />
    </Suspense>
  );
}
