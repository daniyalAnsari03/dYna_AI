import type { Metadata } from "next";
import { SuppliersPage } from "@/components/business/suppliersPage";

export const metadata: Metadata = { title: "Suppliers & purchases · dYna Business" };

export default function Page() {
  return <SuppliersPage />;
}
