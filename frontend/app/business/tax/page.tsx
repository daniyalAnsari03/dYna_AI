import type { Metadata } from "next";
import { TaxPage } from "@/components/business/taxPage";

export const metadata: Metadata = { title: "Tax (GST) · dYna Business" };

export default function Page() {
  return <TaxPage />;
}
