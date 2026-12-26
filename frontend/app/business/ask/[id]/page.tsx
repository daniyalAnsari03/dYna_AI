import type { Metadata } from "next";
import { Suspense } from "react";
import { AskPage } from "@/components/business/checksPage";

export const metadata: Metadata = { title: "OK for a lower price · dYna Business" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <AskPage />
    </Suspense>
  );
}
