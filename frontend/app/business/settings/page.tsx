import type { Metadata } from "next";
import { Suspense } from "react";
import { SettingsPage } from "@/components/business/pages";

export const metadata: Metadata = { title: "Settings · dYna Business" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <SettingsPage />
    </Suspense>
  );
}
