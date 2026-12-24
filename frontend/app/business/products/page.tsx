import type { Metadata } from "next";
import { Suspense } from "react";
import { ProductsPage } from "@/components/business/productsPage";

export const metadata: Metadata = { title: "Products & stock · dYna Business" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ProductsPage />
    </Suspense>
  );
}
