import type { Metadata } from "next";
import { NoticesPage } from "@/components/business/noticesPage";

export const metadata: Metadata = { title: "Notifications · dYna Business" };

export default function Page() {
  return <NoticesPage />;
}
