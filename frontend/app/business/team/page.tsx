import type { Metadata } from "next";
import { Suspense } from "react";
import { TeamPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Team · dYna Business" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <TeamPage />
    </Suspense>
  );
}
