import type { Metadata } from "next";
import { Suspense } from "react";
import { NewChatPage } from "@/components/business/chatPages";

export const metadata: Metadata = { title: "New chat · dYna Business" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <NewChatPage />
    </Suspense>
  );
}
