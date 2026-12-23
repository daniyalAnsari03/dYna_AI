"use client";

import { useParams } from "next/navigation";
import ConnectorDetail from "./ConnectorDetail";
import ConnectorHistory from "./ConnectorHistory";

/** Reads the id on the client so the route needs no server-side params. */
function useConnectorId(): string | null {
  const params = useParams<{ id?: string | string[] }>();
  const raw = params.id;
  const id = Array.isArray(raw) ? raw[0] : raw;
  return typeof id === "string" && id.length > 0 ? id : null;
}

export function ConnectorDetailRoute() {
  const id = useConnectorId();
  return id === null ? null : <ConnectorDetail id={id} />;
}

export function ConnectorHistoryRoute() {
  const id = useConnectorId();
  return id === null ? null : <ConnectorHistory id={id} />;
}
