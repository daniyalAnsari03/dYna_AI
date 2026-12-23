"use client";

import { useState, type FormEvent } from "react";
import { Handle, TITLE_ICON, TITLE_ROW } from "@/components/chat/StepsSheet";
import Icon from "@/components/ui/icons";
import Modal, { useModalClose } from "@/components/ui/Modal";
import { friendlyErrorMessage } from "@/lib/api";
import {
  addMcpConnector,
  loginPage,
  reconnectMcpConnector,
  toolsFound,
  type McpAuth,
  type McpConnection,
} from "@/lib/mcpApi";
import { useIsPhone } from "@/lib/useIsPhone";
import { McpTile } from "./ConnectorLogo";
import { ErrorNote, SuccessNote } from "./shared";

/**
 * "Add custom MCP": name, link and sign-in of the user's own server. The link
 * and the key are sent once to the backend, which tries them and saves them
 * encrypted. They are never shown again.
 */

export type McpModalMode = { kind: "create" } | { kind: "reconnect"; connection: McpConnection };

const SIGN_IN: readonly { value: McpAuth; label: string }[] = [
  { value: "none", label: "None" },
  { value: "key", label: "Key" },
  { value: "oauth", label: "Browser login" },
];

const LABEL = "mb-[7px] mt-4 block text-[13px] text-text-secondary";
const FIELD = "ui-field !bg-tile !py-0 h-[39px]";

export default function McpModal({
  mode,
  onClose,
  onConnected,
}: {
  mode: McpModalMode | null;
  onClose: () => void;
  onConnected: (connection: McpConnection) => void;
}) {
  const phone = useIsPhone();
  return (
    <Modal
      open={mode !== null}
      onClose={onClose}
      labelledBy="mcp-title"
      initialFocus={phone ? undefined : "input:not([readonly])"}
      mobile={phone ? "sheet" : "popup"}
      className={
        phone
          ? "h-[calc(100dvh-var(--m-top)-40px)]"
          : "max-h-[calc(100dvh-32px)] w-full max-w-[560px] overflow-y-auto rounded-[18px] p-[26px]"
      }
    >
      {mode !== null && <McpForm mode={mode} phone={phone} onConnected={onConnected} />}
    </Modal>
  );
}

function McpForm({
  mode,
  phone,
  onConnected,
}: {
  mode: McpModalMode;
  phone: boolean;
  onConnected: (connection: McpConnection) => void;
}) {
  const close = useModalClose();
  const again = mode.kind === "reconnect" ? mode.connection : null;
  const [name, setName] = useState(again?.name ?? "");
  const [url, setUrl] = useState("");
  const [auth, setAuth] = useState<McpAuth>(again?.auth ?? "none");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<number | null>(null);

  const locked = busy || found !== null;
  const canSubmit =
    !locked && name.trim() !== "" && url.trim() !== "" && (auth !== "key" || key.trim() !== "");
  const title = again === null ? "Add custom MCP" : `Reconnect ${again.name}`;
  const action = again === null ? "Add" : "Reconnect";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const sign = { url: url.trim(), auth, ...(auth === "key" ? { key: key.trim() } : {}) };
      const result =
        again === null
          ? await addMcpConnector({ name: name.trim(), ...sign })
          : await reconnectMcpConnector(again.id, sign);
      if (!result.ok) {
        setError(result.reason);
      } else if ("authorize_url" in result) {
        const page = loginPage(result.authorize_url);
        if (page !== null) {
          // the login page sends the user back to /connectors/callback
          window.location.assign(page);
          return;
        }
        setError("The login page of this server cannot be opened.");
      } else {
        setFound(result.tool_count);
        setKey("");
        onConnected(result.connection);
      }
    } catch (reason) {
      setError(friendlyErrorMessage(reason));
    }
    setBusy(false);
  };

  const fields = (
    <>
      <label className="block">
        <span className={LABEL}>Name</span>
        <input
          type="text"
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          readOnly={again !== null || locked}
          placeholder="My Shop"
          className={FIELD}
        />
      </label>
      <label className="block">
        <span className={LABEL}>MCP server link</span>
        <input
          type="text"
          inputMode="url"
          value={url}
          maxLength={2000}
          onChange={(event) => setUrl(event.target.value)}
          readOnly={locked}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="https://shop.example.com/mcp"
          className={`${FIELD} font-['DejaVu_Sans_Mono','Lucida_Console',monospace] !text-[12.5px]`}
        />
      </label>
      {again !== null && (
        <p className="mt-1.5 text-[12px] text-text-secondary">Use the link of the same server: {again.host}.</p>
      )}
      <span id="mcp-sign-in" className={LABEL}>
        Sign-in
      </span>
      <div
        role="radiogroup"
        aria-labelledby="mcp-sign-in"
        className="grid grid-cols-3 rounded-[10px] border border-input-line bg-tile p-[3px] text-center text-[13px]"
      >
        {SIGN_IN.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={auth === option.value}
            disabled={locked}
            onClick={() => {
              setAuth(option.value);
              setError(null);
            }}
            className={`ui-focus rounded-lg p-[7px] leading-[1.2] transition-colors duration-150 ${
              auth === option.value ? "bg-sel" : ""
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {auth === "key" && (
        <label className="block">
          <span className={LABEL}>Key</span>
          <input
            type="password"
            value={found === null ? key : "••••••••••••••••"}
            maxLength={4000}
            onChange={(event) => setKey(event.target.value)}
            readOnly={locked}
            autoComplete="off"
            className={`${FIELD} !text-[13px]`}
          />
        </label>
      )}
      <p className="mt-2.5 flex items-center gap-[7px] text-[12px] text-text-secondary">
        <Icon name="lockSmall" size={13} />
        Saved encrypted. It is never shown again.
      </p>
      {error !== null && (
        <div className="mt-4">
          <ErrorNote message={error} />
        </div>
      )}
      {found !== null && (
        <div className="mt-4">
          <SuccessNote>{`Connected · ${toolsFound(found)}`}</SuccessNote>
        </div>
      )}
      <p className="mt-3.5 text-[12px] leading-[1.5] text-text-secondary">
        Only add servers you trust. dYna sends them the data needed for your request.
      </p>
    </>
  );

  if (phone) {
    return (
      <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
        <Handle />
        <div className={TITLE_ROW}>
          <button type="button" aria-label="Close" onClick={close} className={TITLE_ICON}>
            <Icon name="close" size={22} />
          </button>
          <h2 id="mcp-title" className="truncate font-semibold">
            {title}
          </h2>
        </div>
        <div className="chat-scrollbar min-h-0 flex-1 overflow-y-auto px-[18px] pb-4">{fields}</div>
        <div className="shrink-0 px-4 pb-[max(32px,env(safe-area-inset-bottom))] pt-2">
          <button
            type={found === null ? "submit" : "button"}
            onClick={found === null ? undefined : close}
            disabled={found === null && !canSubmit}
            className="ui-focus h-12 w-full rounded-[24px] bg-m-btn text-[15px] font-semibold text-m-btn-text transition-opacity duration-150 disabled:opacity-50"
          >
            {found !== null ? "Close" : busy ? "Connecting…" : action}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <div className="flex items-center justify-between gap-3 text-[18px] font-semibold">
        <h2 id="mcp-title" className="flex min-w-0 items-center gap-3">
          <McpTile size={36} />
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
      {fields}
      <div className="mt-[18px] flex justify-end gap-2">
        <button type="button" onClick={close} disabled={busy} className="ui-ghost">
          {found !== null ? "Close" : "Cancel"}
        </button>
        {found === null && (
          <button type="submit" disabled={!canSubmit} className="ui-btn">
            {busy ? "Connecting…" : action}
          </button>
        )}
      </div>
    </form>
  );
}
