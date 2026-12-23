import type { Metadata } from "next";
import { Suspense } from "react";
import { OverviewPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Overview · dYna Business" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <OverviewPage />
    </Suspense>
  );
}
