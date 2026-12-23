"use client";

import { useState } from "react";
import { friendlyErrorMessage, isApiError } from "@/lib/api";
import Modal, { useModalClose } from "./Modal";

/** Nothing happens before the click on the confirm button. */
export type ConfirmState = {
  title: string;
  body: string;
  confirmLabel: string;
  run: () => Promise<void>;
};

export default function ConfirmDialog({
  state,
  onClose,
}: {
  state: ConfirmState | null;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open={state !== null}
      onClose={onClose}
      closeDisabled={busy}
      labelledBy="confirm-title"
      initialFocus="[data-autofocus]"
      className="w-full max-w-[430px] rounded-[18px] p-[26px]"
    >
      {state !== null && <ConfirmBody state={state} busy={busy} setBusy={setBusy} />}
    </Modal>
  );
}

function ConfirmBody({
  state,
  busy,
  setBusy,
}: {
  state: ConfirmState;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const close = useModalClose();
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await state.run();
      setBusy(false);
      close();
    } catch (reason) {
      setBusy(false);
      setError(isApiError(reason) ? reason.message : friendlyErrorMessage(reason));
    }
  };

  return (
    <>
      <h2 id="confirm-title" className="text-[18px] font-semibold">
        {state.title}
      </h2>
      <p className="mt-3 text-[14px] leading-relaxed text-text-secondary [overflow-wrap:anywhere]">
        {state.body}
      </p>
      {error !== null && (
        <p role="alert" className="mt-3 text-[13px] text-bad">
          {error}
        </p>
      )}
      <div className="mt-[22px] flex justify-end gap-2">
        <button type="button" data-autofocus disabled={busy} onClick={close} className="ui-ghost">
          Cancel
        </button>
        <button type="button" disabled={busy} onClick={() => void confirm()} className="ui-btn">
          {busy ? "Working…" : state.confirmLabel}
        </button>
      </div>
    </>
  );
}
