import type { Metadata } from "next";
import { CustomersPage } from "@/components/business/salesPage";

export const metadata: Metadata = { title: "Customers · dYna Business" };

export default function Page() {
  return <CustomersPage />;
}
