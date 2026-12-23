import { Suspense } from "react";
import { ConnectorHistoryRoute } from "@/components/connectors/ConnectorRoute";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ConnectorHistoryRoute />
    </Suspense>
  );
}
