import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountPage } from "@/components/business/PhoneMenu";

export const metadata: Metadata = { title: "Settings · dYna Business" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <AccountPage />
    </Suspense>
  );
}
