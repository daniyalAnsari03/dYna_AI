import type { Metadata } from "next";
import AppStart from "@/components/shell/AppStart";
import { OPENING } from "@/oldBrowsers/keep";

export const metadata: Metadata = { title: "dYna AI", robots: { index: false } };

export default function Page() {
  return (
    <>
      <AppStart />
      <script dangerouslySetInnerHTML={{ __html: OPENING }} />
    </>
  );
}
