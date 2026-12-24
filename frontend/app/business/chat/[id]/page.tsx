import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatPage } from "@/components/business/chatPages";

export const metadata: Metadata = { title: "Chat · dYna Business" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ChatPage />
    </Suspense>
  );
}
