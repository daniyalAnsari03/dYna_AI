import type { Metadata } from "next";
import { CashPage } from "@/components/business/cashPage";

export const metadata: Metadata = { title: "Cash & expenses · dYna Business" };

export default function Page() {
  return <CashPage />;
}
