import { Suspense } from "react";
import { McpDetailRoute } from "@/components/connectors/McpDetail";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <McpDetailRoute />
    </Suspense>
  );
}
