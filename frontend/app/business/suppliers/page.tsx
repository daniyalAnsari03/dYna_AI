import type { Metadata } from "next";
import { SuppliersPage } from "@/components/business/suppliersPage";

export const metadata: Metadata = { title: "Suppliers & buying · dYna Business" };

export default function Page() {
  return <SuppliersPage />;
}
