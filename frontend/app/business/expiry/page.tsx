import type { Metadata } from "next";
import { ExpiryPage } from "@/components/business/placesPage";

export const metadata: Metadata = { title: "Expiry dates · dYna Business" };

export default function Page() {
  return <ExpiryPage />;
}
