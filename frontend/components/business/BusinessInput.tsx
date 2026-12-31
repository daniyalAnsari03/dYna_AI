"use client";

import { t } from "@/lib/businessWords";
import { useEffect, useRef, useState } from "react";
import { INPUT_ROUND } from "@/components/chat/chatSize";
import RowBelow from "@/components/chat/PhoneInputMotion";
import Icon, { type IconName } from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import { buys, leads, type MyBusiness } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import { openDialog } from "@/lib/businessDialogs";
import { isPhoto, PHOTO_TYPES, uploadPhoto, uploadSheet, type SentFile } from "@/lib/businessWork";
import { inApp } from "@/lib/nativeApp";
import { useIsPhone } from "@/lib/useIsPhone";
import { useTyping } from "@/lib/useTyping";
import AiPicker from "@/components/ui/AiPicker";
import { BOX, BusinessDialog, ErrorLine, IconBox, Row } from "./parts";

const MOST_FILES = 3;

type Action = "shoot" | "scan" | "purchase" | "product" | "import" | "attach";
const ACTIONS: readonly { id: Action; label: string; sub: string; icon: IconName }[] = [
  { id: "shoot", get label() { return t("Take a photo of a bill"); }, get sub() { return t("Open the camera"); }, icon: "camera" },
  { id: "scan", get label() { return t("Photo of a bill"); }, get sub() { return t("Take a photo or pick one"); }, icon: "camera" },
  { id: "purchase", get label() { return t("New supplier bill"); }, get sub() { return t("Goods that came in, with their prices"); }, icon: "truck" },
  { id: "product", get label() { return t("New product"); }, get sub() { return t("Name, price and stock"); }, icon: "box" },
  { id: "import", get label() { return t("Add from Excel"); }, get sub() { return t("From an Excel file"); }, icon: "file" },
  { id: "attach", get label() { return t("Attach Excel"); }, get sub() { return t("Ask about a file in the chat"); }, icon: "link" },
];

/** What this person may add here; the first photo or file of the list is what can be dropped. */
export const addsOf = (business: MyBusiness): Action[] => [
  ...(buys(business) ? (["scan", "purchase"] as const) : []), ...(leads(business) ? (["product", "import", "attach"] as const) : []),
];

type Attached = { key: number; name: string; file: SentFile | null };

/** The input at the bottom of the overview and of every chat; its buttons stand as in the normal chat. */
export default function BusinessInput({
  placeholder,
  adds,
  busy = false,
  autoFocus = false,
  mode = "home",
  onSend,
}: {
  placeholder: string;
  adds: readonly Action[];
  /** an answer is being written: typing goes on, sending waits */
  busy?: boolean;
  autoFocus?: boolean;
  /** "home": no message yet, all buttons are inside; "chat": only Send is */
  mode?: "home" | "chat";
  onSend: (text: string, files: SentFile[]) => void;
}) {
  const phone = useIsPhone();
  const { typing, watch } = useTyping(phone);
  const home = !phone && mode === "home";
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attached[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const shooter = useRef<HTMLInputElement>(null);
  // a phone browser offers the camera by itself; the Android app has to ask for it
  const shoots = inApp() && adds.includes("scan");
  const actions = ACTIONS.filter((action) => (action.id === "shoot" ? shoots : adds.includes(action.id))).map((action) =>
    shoots && action.id === "scan" ? { ...action, label: t("Pick a photo of a bill"), sub: t("From the photos on this phone"), icon: "image" as const } : action,
  );
  const next = useRef(0);

  useEffect(() => {
    const textarea = box.current;
    if (textarea === null) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
    textarea.style.overflowY = textarea.scrollHeight > 200 ? "auto" : "hidden";
  }, [text, phone, home]);

  const uploading = files.some((item) => item.file === null);
  const ready = (text.trim() !== "" || files.length > 0) && !busy && !uploading;

  const attach = async (chosen: File) => {
    setError(null);
    if (files.length >= MOST_FILES) {
      setError(t`You can send ${MOST_FILES} files at one time.`);
      return;
    }
    next.current += 1;
    const key = next.current;
    setFiles((now) => [...now, { key, name: chosen.name, file: null }]);
    try {
      const { id, name } = await (isPhoto(chosen.name) || chosen.type.startsWith("image/") ? uploadPhoto(chosen) : uploadSheet(chosen));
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
    // the answer needs the room of the keyboard
    if (phone) box.current?.blur();
  };

  const act = (id: Action) => {
    if (id === "attach") picker.current?.click();
    else if (id === "scan") camera.current?.click();
    else if (id === "shoot") shooter.current?.click();
    else if (id === "purchase") openDialog({ kind: "new-purchase", person: null });
    else openDialog(id === "import" ? { kind: "import" } : { kind: "form", product: null });
  };
  const plus = actions.length > 0 &&
    (phone ? (
      <button
        type="button"
        aria-label={t("Add")}
        aria-haspopup="dialog"
        onClick={() => setAdding(true)}
        className="ui-focus relative grid size-9 shrink-0 place-items-center rounded-full bg-[var(--m-plus)] after:absolute after:-inset-1"
      >
        <Icon name="plus" size={20} />
      </button>
    ) : (
      <PopMenu
        label={t("Add")}
        align="start"
        width={230}
        gap={12}
        triggerClassName={`ui-focus relative block shrink-0 rounded-full after:absolute after:-inset-2 ${home ? "" : "ml-1"}`}
        items={actions.map((action) => ({
          label: action.label,
          icon: <Icon name={action.icon} size={17} strokeWidth={1.5} />,
          onSelect: () => act(action.id),
        }))}
      >
        <Icon name="plus" size={home ? 20 : 18} />
      </PopMenu>
    ));
  const model = <AiPicker chat="business" phone={phone} className={phone ? "mb-1.5 ml-auto mr-1" : home ? "" : "mr-1"} />;
  const sendButton = (
    <button
      type="submit"
      aria-label={t("Send")}
      disabled={!ready}
      className="ui-focus relative grid size-9 shrink-0 place-items-center rounded-full bg-btn text-btn-text transition-[background-color,transform] duration-150 ease-out after:absolute after:-inset-1 enabled:hover:bg-btn-hover enabled:active:scale-95 max-lg:bg-m-btn max-lg:text-m-btn-text"
    >
      <Icon name="arrowUp" size={phone ? 19 : 18} />
    </button>
  );

  return (
    <form
      {...watch}
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      {([["attach", picker, ".xlsx", t("Excel file")], ["scan", camera, PHOTO_TYPES, t("Photo of a bill")]] as const).map(
        ([id, ref, accept, label]) =>
          adds.includes(id) && (
            <input
              key={id}
              ref={ref}
              type="file"
              accept={accept}
              hidden
              aria-label={label}
              onChange={(event) => {
                const chosen = event.target.files?.[0];
                if (chosen !== undefined) void attach(chosen);
                event.target.value = "";
              }}
            />
          ),
      )}
      {shoots && (
        <input
          ref={shooter}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          aria-label={t("Take a photo of a bill")}
          onChange={(event) => {
            const taken = event.target.files?.[0];
            if (taken !== undefined) void attach(taken);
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
              <Icon name={isPhoto(item.name) ? "image" : "file"} size={15} />
              <span className="min-w-0 truncate">{item.name}</span>
              {item.file === null ? (
                <span role="status" className="text-text-secondary">
                  {t("Reading…")}
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={t`Remove ${item.name}`}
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
        className={`border lg:border-input-line lg:bg-input ${INPUT_ROUND} ${
          home ? "px-[18px] py-[13px]" : `relative flex min-h-12 items-center py-[5px] pr-3 max-lg:items-end max-lg:gap-3.5 max-lg:pr-[5px] ${phone && !typing && plus ? "pl-[5px]" : "pl-[18px] max-lg:pl-[17px]"}`
        }`}
        style={phone ? { background: "var(--m-input)", borderColor: "var(--m-input-line)" } : undefined}
      >
        {phone && !typing && plus}
        <div className={home ? "" : "flex min-h-9 min-w-0 flex-1 items-center"}>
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
              if (dropped === undefined || !adds.includes(dropped.type.startsWith("image/") ? "scan" : "attach")) return;
              event.preventDefault();
              void attach(dropped);
            }}
            className={`chat-scrollbar block w-full resize-none border-0 bg-transparent p-0 text-[16px] leading-[normal] ${home ? "min-h-10" : "lg:py-[5px]"} text-text outline-none placeholder:text-text-secondary placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap placeholder:opacity-100`}
          />
        </div>
        {home ? (
          <div className="flex items-center gap-2">
            {plus}
            <span className="flex-1" />
            {model}
            {sendButton}
          </div>
        ) : (
          sendButton
        )}
        {phone && (
          <RowBelow inBox shown={typing}>
            {plus}
            {model}
          </RowBelow>
        )}
      </div>
      {!home && !phone && (
        <div className="mt-2.5 flex min-h-8 items-center gap-2">
          {plus}
          <span className="flex-1" />
          {model}
        </div>
      )}
      <BusinessDialog open={adding} title={t("Add")} onClose={() => setAdding(false)}>
        <div className={`${BOX} shrink-0`}>
          {actions.map((action) => (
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
