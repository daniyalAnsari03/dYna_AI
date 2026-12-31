"use client";

import { useEffect, useState, type ComponentType } from "react";

const RETRY_MS = 1500;
const RELOADED = "dyna-part-reloaded";

/** After a release an open page can ask for a part that is gone: then the page is loaded anew, once a minute at most. */
function loadPageAgain(): void {
  try {
    if (Date.now() - Number(window.sessionStorage.getItem(RELOADED) ?? 0) < 60_000) return;
    window.sessionStorage.setItem(RELOADED, String(Date.now()));
  } catch {
    return;
  }
  window.location.reload();
}

/** A part of the app that is loaded when it is shown for the first time. Without a connection it tries again. */
export function later<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let Ready: ComponentType<P> | null = null;
  let going: Promise<void> | null = null;
  const get = () =>
    (going ??= load().then(
      (part) => {
        Ready = part;
      },
      (reason: unknown) => {
        going = null;
        throw reason;
      },
    ));

  return function Later(props: P) {
    const [Part, setPart] = useState<ComponentType<P> | null>(() => Ready);
    useEffect(() => {
      if (Part !== null) return;
      let on = true;
      let tries = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const go = () =>
        void get().then(
          () => {
            if (on) setPart(() => Ready);
          },
          () => {
            if (!on) return;
            tries += 1;
            if (tries >= 3 && navigator.onLine) loadPageAgain();
            timer = setTimeout(go, RETRY_MS);
          },
        );
      go();
      return () => {
        on = false;
        clearTimeout(timer);
      };
    }, [Part]);
    return Part === null ? null : <Part {...props} />;
  };
}
