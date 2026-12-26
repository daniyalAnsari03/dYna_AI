import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import BusinessFrame from "@/components/business/BusinessFrame";

// so it can stand on the Home Screen as its own app; an iPhone rings only then
export const metadata: Metadata = {
  manifest: "/business.webmanifest",
  icons: { apple: "/business-icon-180.png" },
  appleWebApp: { capable: true, title: "dYna Business", statusBarStyle: "default" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function BusinessLayout({ children }: LayoutProps<"/business">) {
  return (
    <Suspense fallback={null}>
      <BusinessFrame>{children}</BusinessFrame>
    </Suspense>
  );
}
