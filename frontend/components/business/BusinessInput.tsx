"use client";

import { useEffect, useRef, useState } from "react";
import Icon, { type IconName } from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import { businessErrorMessage } from "@/lib/businessApi";
import { openDialog } from "@/lib/businessDialogs";
import { uploadSheet, type SentFile } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { BOX, BusinessDialog, ErrorLine, IconBox, Row } from "./parts";

const MOST_FILES = 3;

type Action = "product" | "import" | "attach";
const ACTIONS: readonly { id: Action; label: string; sub: string; icon: IconName }[] = [
  { id: "product", label: "New product", sub: "Name, price and stock", icon: "box" },
  { id: "import", label: "Import products", sub: "From an Excel file", icon: "file" },
  { id: "attach", label: "Attach Excel", sub: "Ask about a file in the chat", icon: "link" },
];

type Attached = { key: number; name: string; file: SentFile | null };

/** The round input at the bottom of the overview and of every chat. */
export default function BusinessInput({
  placeholder,
  leader,
  busy = false,
  autoFocus = false,
  onSend,
}: {
  placeholder: string;
  /** may add products and attach files */
  leader: boolean;
  /** an answer is being written: typing goes on, sending waits */
  busy?: boolean;
  autoFocus?: boolean;
  onSend: (text: string, files: SentFile[]) => void;
}) {
  const phone = useIsPhone();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attached[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const next = useRef(0);

  useEffect(() => {
    const textarea = box.current;
    if (textarea === null) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`;
    textarea.style.overflowY = textarea.scrollHeight > 160 ? "auto" : "hidden";
  }, [text, phone]);

  const uploading = files.some((item) => item.file === null);
  const ready = (text.trim() !== "" || files.length > 0) && !busy && !uploading;

  const attach = async (chosen: File) => {
    setError(null);
    if (files.length >= MOST_FILES) {
      setError(`Up to ${MOST_FILES} files go with one message.`);
      return;
    }
    next.current += 1;
    const key = next.current;
    setFiles((now) => [...now, { key, name: chosen.name, file: null }]);
    try {
      const { id, name } = await uploadSheet(chosen);
      setFiles((now) => now.map((item) => (item.key === key ? { ...item, file: { id, name } } : item)));
    } catch (reason) {
      setFiles((now) => now.filter((item) => item.key !== key));
      setError(businessErrorMessage(reason));
    }
  };

  const send = () => {
    if (!ready) return;
    onSend(text.trim(), files.flatMap((item) => (item.file === null ? [] : [item.file])));
    setText("");
    setFiles([]);
    setError(null);
  };

  const act = (id: Action) => {
    if (id === "attach") picker.current?.click();
    else openDialog(id === "import" ? { kind: "import" } : { kind: "form", product: null });
  };
  const plus = <Icon name="plus" size={phone ? 20 : 18} />;

  return (
    <form
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      {leader && (
        <input
          ref={picker}
          type="file"
          accept=".xlsx"
          hidden
          aria-label="Excel file"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            if (chosen !== undefined) void attach(chosen);
            event.target.value = "";
          }}
        />
      )}
      {error !== null && (
        <div className="mb-2 px-3">
          <ErrorLine>{error}</ErrorLine>
        </div>
      )}
      {files.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2 px-1">
          {files.map((item) => (
            <li key={item.key} className="ui-chip min-w-0 max-w-full border border-input-line">
              <Icon name="file" size={15} />
              <span className="min-w-0 truncate">{item.name}</span>
              {item.file === null ? (
                <span role="status" className="text-text-secondary">
                  Reading…
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={`Remove ${item.name}`}
                  onClick={() => setFiles((now) => now.filter((other) => other.key !== item.key))}
                  className="ui-focus relative rounded text-text-secondary after:absolute after:-inset-2 hover:text-text"
                >
                  <Icon name="close" size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div
        className={`flex items-end rounded-[26px] border max-lg:min-h-12 max-lg:gap-3 max-lg:rounded-[24px] max-lg:p-[5px] lg:min-h-[51px] lg:border-input-line lg:bg-input lg:p-[7px] ${leader ? "lg:pl-[13px]" : "lg:pl-5 max-lg:pl-[17px]"}`}
        style={phone ? { background: "var(--m-input)", borderColor: "var(--m-input-line)" } : undefined}
      >
        {leader &&
          (phone ? (
            <button
              type="button"
              aria-label="Add"
              aria-haspopup="dialog"
              onClick={() => setAdding(true)}
              className="ui-focus relative grid size-9 shrink-0 place-items-center rounded-full bg-[var(--m-plus)] after:absolute after:-inset-1"
            >
              {plus}
            </button>
          ) : (
            <PopMenu
              label="Add"
              align="start"
              width={230}
              gap={12}
              triggerClassName="ui-focus mr-2 grid size-9 shrink-0 place-items-center rounded-full transition-colors duration-150 hover:bg-sel"
              items={ACTIONS.map((action) => ({
                label: action.label,
                icon: <Icon name={action.icon} size={17} strokeWidth={1.5} />,
                onSelect: () => act(action.id),
              }))}
            >
              {plus}
            </PopMenu>
          ))}
        <div className="flex min-h-9 min-w-0 flex-1 items-center">
          <textarea
            ref={box}
            value={text}
            rows={1}
            maxLength={8000}
            autoFocus={autoFocus && !phone}
            placeholder={placeholder}
            aria-label={placeholder}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }}
            onDrop={(event) => {
              const dropped = event.dataTransfer.files[0];
              if (dropped === undefined || !leader) return;
              event.preventDefault();
              void attach(dropped);
            }}
            className="chat-scrollbar block w-full resize-none border-0 bg-transparent p-0 text-[16px] leading-[1.35] text-text outline-none placeholder:text-text-secondary placeholder:opacity-100"
          />
        </div>
        <button
          type="submit"
          aria-label="Send"
          disabled={!ready}
          className="ui-focus relative ml-2 grid size-9 shrink-0 place-items-center rounded-full bg-btn text-btn-text transition-[background-color,transform] duration-150 ease-out after:absolute after:-inset-1 enabled:hover:bg-btn-hover enabled:active:scale-95 max-lg:ml-0 max-lg:bg-m-btn max-lg:text-m-btn-text"
        >
          <Icon name="arrowUp" size={phone ? 19 : 18} />
        </button>
      </div>
      <BusinessDialog open={adding} title="Add" onClose={() => setAdding(false)}>
        <div className={`${BOX} shrink-0`}>
          {ACTIONS.map((action) => (
            <Row
              key={action.label}
              left={<IconBox name={action.icon} />}
              title={action.label}
              sub={action.sub}
              onClick={() => {
                setAdding(false);
                act(action.id);
              }}
            />
          ))}
        </div>
      </BusinessDialog>
    </form>
  );
}
