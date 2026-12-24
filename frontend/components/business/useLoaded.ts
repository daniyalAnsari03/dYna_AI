"use client";

import { useEffect, useRef, useState } from "react";
import { businessErrorMessage } from "@/lib/businessApi";

/**
 * One answer of the server, loaded again when the key changes or the window
 * comes back to the front. The older answer stays until the new one is there.
 */
export function useLoaded<T>(key: string, load: () => Promise<T>): { data: T | null; error: string | null } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });

  useEffect(() => {
    let open = true;
    const run = async () => {
      try {
        const next = await latest.current();
        if (!open) return;
        setData(next);
        setError(null);
      } catch (reason) {
        if (open) setError(businessErrorMessage(reason));
      }
    };
    const again = () => void run();
    again();
    window.addEventListener("focus", again);
    return () => {
      open = false;
      window.removeEventListener("focus", again);
    };
  }, [key]);

  return { data, error };
}
