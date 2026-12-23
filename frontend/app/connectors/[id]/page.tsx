import { Suspense } from "react";
import { ConnectorDetailRoute } from "@/components/connectors/ConnectorRoute";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ConnectorDetailRoute />
    </Suspense>
  );
}
