import type { Metadata } from "next";
import { GivenPage } from "@/components/business/givenPage";

export const metadata: Metadata = { title: "Goods given to show · dYna Business" };

export default function Page() {
  return <GivenPage />;
}
