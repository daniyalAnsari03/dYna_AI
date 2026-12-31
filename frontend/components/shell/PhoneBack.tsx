"use client";

import { useEffect } from "react";
import { onPhoneBack } from "@/lib/nativeApp";

/** The back button of an Android phone closes what lies on top first, then it goes one page back. */
export default function PhoneBack() {
  useEffect(
    () =>
      onPhoneBack((canGoBack) => {
        // every menu, sheet and popup already closes on Escape and says so
        const closed = !document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
        if (!closed && canGoBack) window.history.back();
      }),
    [],
  );
  return null;
}
