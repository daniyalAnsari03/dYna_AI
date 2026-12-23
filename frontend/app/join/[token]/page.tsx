import type { Metadata } from "next";
import { Suspense } from "react";
import Join from "@/components/business/Join";

// The address is the secret: no search engine, and no other site learns it.
export const metadata: Metadata = {
  title: "Join a business · dYna",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default function JoinPage() {
  return (
    <Suspense fallback={null}>
      <Join />
    </Suspense>
  );
}
