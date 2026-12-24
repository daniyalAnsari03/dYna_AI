import type { Metadata } from "next";
import { OrdersPage } from "@/components/business/ordersPage";

export const metadata: Metadata = { title: "Orders & quotations · dYna Business" };

export default function Page() {
  return <OrdersPage />;
}
