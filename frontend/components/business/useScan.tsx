"use client";

import { t } from "@/lib/businessWords";
import { useRef, useState } from "react";
import { businessErrorMessage } from "@/lib/businessApi";
import { PHOTO_TYPES, uploadPhoto, type SentFile } from "@/lib/businessWork";

/** One press: choose or take a photo of a bill, and it is sent into a new chat. */
export function useScan(start: (text: string, files: SentFile[]) => void) {
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const read = async (chosen: File) => {
    setBusy(true);
    setError(null);
    try {
      const { id, name } = await uploadPhoto(chosen);
      start("", [{ id, name }]);
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  const input = (
    <input
      ref={picker}
      type="file"
      accept={PHOTO_TYPES}
      hidden
      aria-label={t("Photo of a bill")}
      onChange={(event) => {
        const chosen = event.target.files?.[0];
        if (chosen !== undefined && !busy) void read(chosen);
        event.target.value = "";
      }}
    />
  );
  return { input, busy, error, pick: () => picker.current?.click() };
}
