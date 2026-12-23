import { Suspense } from "react";
import McpCallback from "@/components/connectors/McpCallback";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <McpCallback />
    </Suspense>
  );
}
