import type { Metadata } from "next";
import { Suspense } from "react";
import { SectionPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Workspace · dYna Business" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <SectionPage />
    </Suspense>
  );
}
