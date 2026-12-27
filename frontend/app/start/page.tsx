import type { Metadata } from "next";
import AppStart from "@/components/shell/AppStart";

export const metadata: Metadata = { title: "dYna AI", robots: { index: false } };

export default function Page() {
  return <AppStart />;
}
