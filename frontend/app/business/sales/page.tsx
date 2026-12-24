import type { Metadata } from "next";
import { SalesPage } from "@/components/business/salesPage";

export const metadata: Metadata = { title: "Sales · dYna Business" };

export default function Page() {
  return <SalesPage />;
}
