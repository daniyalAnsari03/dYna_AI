import { useEffect, useState } from "react";
import { onPhone } from "./phoneGo";

/**
 * A new number each time the page of this component was left. Next.js keeps a page that was left, hidden, and a popup
 * cannot end its closing there: it would be seen for a moment on the way back. With this number as its key it starts
 * anew. Only on a phone, where popups are left open until the next page is there.
 */
export function useVisit(): number {
  const [visit, setVisit] = useState(0);
  useEffect(
    () => () => {
      if (onPhone()) setVisit((number) => number + 1);
    },
    [],
  );
  return visit;
}
