import type { Metadata } from "next";
import { Suspense } from "react";
import SharedChat from "@/components/share/SharedChat";

// The address is the secret: no search engine, and no other site learns it.
export const metadata: Metadata = {
  title: "Shared chat · dYna",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default function SharePage() {
  return (
    <Suspense fallback={null}>
      <SharedChat />
    </Suspense>
  );
}
