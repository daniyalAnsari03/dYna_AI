import type { Metadata } from "next";
import { Suspense } from "react";
import Setup from "@/components/business/Setup";

export const metadata: Metadata = { title: "Set up · dYna Business" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Setup />
    </Suspense>
  );
}
