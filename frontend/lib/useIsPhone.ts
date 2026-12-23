import { useSyncExternalStore } from "react";

/** Below Tailwind's `lg`: the phone design, the same border as `max-lg:`. */
export const PHONE_QUERY = "(width < 64rem)";

function subscribe(listener: () => void): () => void {
  const media = window.matchMedia(PHONE_QUERY);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

/** True while the phone design is shown; false on the server. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}
