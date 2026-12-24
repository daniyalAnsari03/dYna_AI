"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import type { MyBusiness } from "@/lib/business";
import { useBusiness } from "@/lib/businessStore";

/** The frame draws a page only with a business; this hands it over. */
export function WithBusiness({ children }: { children: (business: MyBusiness) => ReactNode }) {
  const state = useBusiness();
  return state.status === "ready" ? children(state.business) : null;
}

/** A page the role may not open goes back to the overview. */
export function Leave() {
  const router = useRouter();
  useEffect(() => router.replace("/business"), [router]);
  return null;
}
