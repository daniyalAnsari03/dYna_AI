import type { Metadata } from "next";
import { ChecksPage } from "@/components/business/checksPage";

export const metadata: Metadata = { title: "Please check · dYna Business" };

export default function Page() {
  return <ChecksPage />;
}
