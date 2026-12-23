"use client";

import { useState, type FormEvent } from "react";
import { useAccount } from "@/components/auth/UserRow";
import Modal from "@/components/ui/Modal";
import { forgotPin, lockErrorMessage } from "@/lib/chatLocks";
import { CHAT_COPY } from "./constants";
import { POPUP } from "./ShareDialog";

const LENGTH = 4;

export type PinRequest = {
  /** create: the first PIN; reset: a new one after signing in again; open: the PIN there is */
  kind: "create" | "reset" | "open";
  onPin: (pin: string) => Promise<void>;
};

const TEXT = {
  create: ["Create a PIN", "You need this 4-digit PIN to open your locked chats.", "Lock chat"],
  reset: ["Create a PIN", "You need this 4-digit PIN to open your locked chats.", CHAT_COPY.save],
  open: ["Enter your PIN", "This chat is locked.", "Open"],
} as const;

export default function PinDialog({
  request,
  onClose,
}: {
  request: PinRequest | null;
  onClose: () => void;
}) {
  return (
    <Modal
      open={request !== null}
      onClose={onClose}
      labelledBy="pin-title"
      initialFocus="input"
      className={POPUP}
    >
      {request !== null && <PinForm key={request.kind} request={request} onClose={onClose} />}
    </Modal>
  );
}

/** Four boxes over one real field, so typing, pasting and phone keyboards all work. */
function PinBoxes({
  value,
  onChange,
  invalid,
}: {
  value: string;
  onChange: (pin: string) => void;
  invalid: boolean;
}) {
  const [focused, setFocused] = useState(true);
  return (
    <div className="relative mt-5 w-fit">
      <input
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, LENGTH))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        // the next digit always goes to the end
        onSelect={(event) => event.currentTarget.setSelectionRange(value.length, value.length)}
        inputMode="numeric"
        autoComplete="off"
        name="chat-pin"
        aria-label="PIN"
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? "pin-error" : undefined}
        data-1p-ignore
        data-lpignore="true"
        // drawn as dots below, never as numbers
        className="absolute inset-0 z-10 w-full cursor-text text-[16px] opacity-0 outline-none"
      />
      <div aria-hidden="true" className="flex gap-3">
        {Array.from({ length: LENGTH }, (_, index) => (
          <span
            key={index}
            className={`grid h-14 w-[52px] place-items-center rounded-[12px] border bg-input text-[26px] transition-colors duration-150 ${
              focused && index === Math.min(value.length, LENGTH - 1)
                ? "border-[var(--btn)]"
                : "border-input-line"
            }`}
          >
            {index < value.length ? "•" : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function PinForm({ request, onClose }: { request: PinRequest; onClose: () => void }) {
  const { logout } = useAccount();
  const [title, text, action] = TEXT[request.kind];
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (reason) {
      setError(lockErrorMessage(reason));
      setPin("");
    } finally {
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pin.length === LENGTH) void run(() => request.onPin(pin));
  };

  const problem = error && (
    <p id="pin-error" role="alert" className="mt-3 text-[13px] text-bad">
      {error}
    </p>
  );

  if (forgot) {
    return (
      <>
        <h2 id="pin-title" className="text-[18px] font-semibold">
          Forgot PIN?
        </h2>
        <p className="mt-3 text-[14px] leading-[1.6] text-text-secondary">
          Log in again to set a new PIN. Your chats are not deleted.
        </p>
        {problem}
        <div className="mt-auto flex justify-end gap-2 pt-[22px]">
          <button type="button" onClick={() => setForgot(false)} className="ui-ghost">
            {CHAT_COPY.cancel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await forgotPin();
                // the page is kept behind the login, so the popup goes first
                onClose();
                await logout();
              })
            }
            className="ui-btn"
          >
            Log in again
          </button>
        </div>
      </>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col">
      <h2 id="pin-title" className="text-[18px] font-semibold">
        {title}
      </h2>
      <p className="mt-3 text-[14px] leading-[1.6] text-text-secondary">{text}</p>
      <PinBoxes
        value={pin}
        invalid={error !== null}
        onChange={(next) => {
          setPin(next);
          if (next !== "") setError(null);
        }}
      />
      {problem}
      <div className="mt-auto flex items-center justify-end gap-2 pt-[18px]">
        {request.kind === "open" && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setForgot(true);
            }}
            className="ui-focus mr-auto rounded text-[13px] text-text-secondary underline underline-offset-[3px]"
          >
            Forgot PIN?
          </button>
        )}
        <button type="button" onClick={onClose} className="ui-ghost">
          {CHAT_COPY.cancel}
        </button>
        <button type="submit" disabled={busy || pin.length < LENGTH} className="ui-btn">
          {action}
        </button>
      </div>
    </form>
  );
}
