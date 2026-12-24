import type { Metadata } from "next";
import { PlacesPage } from "@/components/business/placesPage";

export const metadata: Metadata = { title: "Godown / branches · dYna Business" };

export default function Page() {
  return <PlacesPage />;
}
