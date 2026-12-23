"use client";

import { useEffect, useState } from "react";
import { getMe, getServiceHealth } from "@/lib/tsApi";

type ServiceState = "checking" | "online" | "offline";

/**
 * Proves frontend -> ts-service connectivity. Failures stay quiet: the health
 * check falls back to "offline" and the identity check simply shows nothing.
 */
export default function ServiceStatus() {
  const [state, setState] = useState<ServiceState>("checking");
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    void getServiceHealth()
      .then(() => {
        if (active) setState("online");
      })
      .catch(() => {
        if (active) setState("offline");
      });

    void getMe()
      .then((user) => {
        if (active && user.email) setEmail(user.email);
      })
      .catch(() => {
        // Quiet by design: /me is only shown when it succeeds.
      });

    return () => {
      active = false;
    };
  }, []);

  if (state === "checking" && email === null) return null;

  return (
    <div className="mt-6 flex flex-col gap-1 text-[13px] text-text-faint">
      {state !== "checking" && (
        <p>{`TypeScript service: ${state}`}</p>
      )}
      {email !== null && <p>{`Signed in as ${email}`}</p>}
    </div>
  );
}
