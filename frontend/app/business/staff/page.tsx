import type { Metadata } from "next";
import { StaffPage } from "@/components/business/staffPage";

export const metadata: Metadata = { title: "Staff & salary · dYna Business" };

export default function Page() {
  return <StaffPage />;
}
