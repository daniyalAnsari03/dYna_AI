import type { Metadata } from "next";
import { OrdersPage } from "@/components/business/ordersPage";

export const metadata: Metadata = { title: "Orders & price offers · dYna Business" };

export default function Page() {
  return <OrdersPage />;
}
