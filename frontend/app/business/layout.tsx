import { Suspense } from "react";
import BusinessFrame from "@/components/business/BusinessFrame";

export default function BusinessLayout({ children }: LayoutProps<"/business">) {
  return (
    <Suspense fallback={null}>
      <BusinessFrame>{children}</BusinessFrame>
    </Suspense>
  );
}
