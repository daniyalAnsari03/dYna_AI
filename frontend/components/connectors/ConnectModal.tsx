"use client";

import { useState, type FormEvent } from "react";
import Icon from "@/components/ui/icons";
import Modal, { useModalClose } from "@/components/ui/Modal";
import { friendlyErrorMessage } from "@/lib/api";
import {
  PROVIDER_OPTIONS,
  reconnectConnector,
  testConnection,
  type Connection,
  type ProviderKey,
} from "@/lib/connectorsApi";
import { ErrorNote, LogoBox, SuccessNote } from "./shared";

/**
 * Connect popup: Name + Connection string, Test connection. The string is
 * sent once to the backend, which tests it and saves it encrypted only when
 * the test passes. It is never shown again, so the field is cleared after
 * every attempt that succeeds.
 */

type Mode =
  | { kind: "create"; provider: ProviderKey }
  | { kind: "reconnect"; connection: Connection };

export default function ConnectModal({
  mode,
  onClose,
  onConnected,
}: {
  mode: Mode | null;
  onClose: () => void;
  onConnected: (connection: Connection) => void;
}) {
  return (
    <Modal
      open={mode !== null}
      onClose={onClose}
      labelledBy="connect-title"
      initialFocus="input:not([disabled])"
      className="max-h-[calc(100dvh-32px)] w-full max-w-[560px] overflow-y-auto rounded-[18px] p-[26px] lg:-translate-y-[33px]"
    >
      {mode !== null && <ConnectForm mode={mode} onConnected={onConnected} />}
    </Modal>
  );
}

const LABEL = "mb-[7px] mt-4 block text-[13px] text-text-secondary";

/** The string with its password as dots; null when there is no password yet. */
function masked(value: string): string | null {
  const match = /^([a-z]+:\/\/[^:@/\s]*:)(.+)(@[^@]+)$/i.exec(value.trim());
  return match ? `${match[1]}••••••••${match[3]}` : null;
}

function ConnectForm({
  mode,
  onConnected,
}: {
  mode: Mode;
  onConnected: (connection: Connection) => void;
}) {
  const close = useModalClose();
  const [name, setName] = useState(mode.kind === "reconnect" ? mode.connection.name : "");
  const [connectionString, setConnectionString] = useState("");
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** after success only the masked text is left on screen */
  const [done, setDone] = useState<string | null>(null);

  const locked = busy || done !== null;
  const canSubmit = !locked && name.trim().length > 0 && connectionString.trim().length > 0;
  const preview = done ?? (typing ? null : masked(connectionString));
  const provider = mode.kind === "create" ? mode.provider : mode.connection.provider;
  const title =
    mode.kind === "create"
      ? `Connect ${PROVIDER_OPTIONS.find((option) => option.key === mode.provider)?.label ?? "database"}`
      : `Reconnect ${mode.connection.name}`;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const result =
        mode.kind === "create"
          ? await testConnection({
              name: name.trim(),
              provider: mode.provider,
              connection_string: connectionString.trim(),
            })
          : await reconnectConnector(mode.connection.id, connectionString.trim());
      if (!result.ok) {
        setError(result.reason);
        return;
      }
      setDone(masked(connectionString) ?? "••••••••");
      setConnectionString("");
      onConnected(result.connection);
    } catch (reason) {
      setError(friendlyErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)}>
      <div className="flex items-center justify-between gap-3 text-[18px] font-semibold">
        <h2 id="connect-title" className="flex min-w-0 items-center gap-3">
          <LogoBox provider={provider} size={36} logo={20} />
          <span className="truncate">{title}</span>
        </h2>
        <button
          type="button"
          aria-label="Close"
          onClick={close}
          className="ui-focus -m-2 rounded-lg p-2 text-text-secondary transition-colors duration-150 hover:bg-sel hover:text-text"
        >
          <Icon name="close" size={20} />
        </button>
      </div>

      <label className="block">
        <span className={LABEL}>Name</span>
        <input
          type="text"
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          readOnly={mode.kind === "reconnect" || locked}
          placeholder="My Store"
          className="ui-field !bg-tile !py-0 h-[39px]"
        />
      </label>
      <label className="block">
        <span className={LABEL}>Connection string</span>
        <span className="relative block">
          <input
            type="password"
            value={connectionString}
            onChange={(event) => setConnectionString(event.target.value)}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
            readOnly={locked}
            autoComplete="off"
            spellCheck={false}
            placeholder={done === null ? "postgresql://user:password@host:6543/postgres" : ""}
            className={`ui-field !bg-tile !py-0 h-[38px] font-['DejaVu_Sans_Mono','Lucida_Console',monospace] !text-[12.5px] ${
              preview !== null ? "!text-transparent" : ""
            }`}
          />
          {preview !== null && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-[14px] right-1 flex items-center overflow-hidden whitespace-nowrap font-['DejaVu_Sans_Mono','Lucida_Console',monospace] text-[12.5px]"
            >
              {preview}
            </span>
          )}
        </span>
      </label>
      <p className="mt-2.5 flex items-center gap-[7px] text-[12px] text-text-secondary">
        <Icon name="lockSmall" size={13} />
        Saved encrypted. It is never shown again.
      </p>
      {mode.kind === "reconnect" && (
        <p className="mt-1.5 text-[12px] text-text-secondary">
          Use the same host and database: {mode.connection.host}/{mode.connection.database}.
        </p>
      )}
      {error !== null && (
        <div className="mt-4">
          <ErrorNote message={error} />
        </div>
      )}
      {done !== null && (
        <div className="mt-4">
          <SuccessNote>Connected</SuccessNote>
        </div>
      )}
      <div className="mt-[18px] flex justify-end gap-2">
        <button type="button" onClick={close} disabled={busy} className="ui-ghost">
          {done !== null ? "Close" : "Cancel"}
        </button>
        {done === null && (
          <button type="submit" disabled={!canSubmit} className="ui-btn">
            {busy ? "Testing…" : "Test connection"}
          </button>
        )}
      </div>
    </form>
  );
}
