"use client";

import { useEffect, useRef, useState } from "react";
import AiPicker from "@/components/ui/AiPicker";
import Icon from "@/components/ui/icons";
import { CHAT_COPY, TOOL_OPTIONS, type ToolName } from "./constants";
import { INPUT_ROUND, SMALL_BUTTON } from "./chatSize";
import PhotoViewer from "./PhotoViewer";
import ToolsMenu from "./ToolsMenu";
import type { Photo } from "@/lib/photos";
import { useTyping } from "@/lib/useTyping";

type ChatInputProps = {
  goal: string;
  onGoalChange: (value: string) => void;
  tools: ToolName[];
  onToggleTool: (name: ToolName) => void;
  requireApproval: boolean;
  onToggleApproval: () => void;
  onSubmit: () => void;
  busy: boolean;
  locked?: boolean;
  mode?: "home" | "chat";
  /** the round one-line input of the phone design */
  phone?: boolean;
  onMenuOpenChange?: (open: boolean) => void;
  /** photos that go with the next message */
  photos?: readonly Photo[];
  /** not given: photos cannot be added */
  onAddPhotos?: (files: readonly File[]) => void;
  onRemovePhoto?: (index: number) => void;
  /** the person can choose the AI here */
  chooseAi?: boolean;
};

export default function ChatInput({
  goal,
  onGoalChange,
  tools,
  onToggleTool,
  requireApproval,
  onToggleApproval,
  onSubmit,
  busy,
  locked = false,
  mode = "home",
  phone = false,
  onMenuOpenChange,
  photos = [],
  onAddPhotos,
  onRemovePhoto,
  chooseAi = false,
}: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [shownPhoto, setShownPhoto] = useState<number | null>(null);
  const take = (list: FileList | null | undefined): boolean => {
    const files = [...(list ?? [])].filter((file) => file.type.startsWith("image/"));
    if (files.length === 0 || !onAddPhotos || busy || locked) return false;
    onAddPhotos(files);
    return true;
  };
  const chatMode = mode === "chat";
  const { typing, watch } = useTyping(phone, busy || locked);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
    textarea.style.overflowY = textarea.scrollHeight > 200 ? "auto" : "hidden";
  }, [goal, chatMode, phone]);

  const textarea = (
    <textarea
      ref={textareaRef}
      value={goal}
      onChange={(event) => onGoalChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          onSubmit();
        }
      }}
      onPaste={(event) => {
        if (take(event.clipboardData.files)) event.preventDefault();
      }}
      placeholder={chatMode ? CHAT_COPY.placeholderReply : CHAT_COPY.placeholder}
      aria-label={chatMode ? CHAT_COPY.placeholderReply : CHAT_COPY.placeholder}
      rows={1}
      disabled={busy || locked}
      className={`chat-scrollbar block w-full resize-none border-0 bg-transparent p-0 text-[16px] leading-[normal] text-text outline-none placeholder:text-text-secondary placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap placeholder:opacity-100 ${
        phone ? "min-w-0 flex-1" : chatMode ? "min-w-0 flex-1 !py-[5px]" : "min-h-10"
      }`}
    />
  );

  const send = (
    <button
      type="submit"
      aria-label={CHAT_COPY.send}
      disabled={(!goal.trim() && photos.length === 0) || busy || locked}
      className={`ui-focus grid size-9 shrink-0 place-items-center rounded-full transition-[background-color,transform] duration-150 ease-out enabled:active:scale-95 ${
        phone ? "relative bg-m-btn text-m-btn-text after:absolute after:-inset-1" : "bg-btn text-btn-text enabled:hover:bg-btn-hover"
      }`}
    >
      <Icon name="arrowUp" size={phone ? 19 : 18} />
    </button>
  );

  const picker = chooseAi && <AiPicker chat="chat" phone={phone} className={phone ? "mr-3" : chatMode ? "mr-1" : ""} />;

  const chips = TOOL_OPTIONS.filter((tool) => tools.includes(tool.name)).map((tool) => (
    <span key={tool.name} className={`ui-chip ${SMALL_BUTTON}`}>
      <Icon name={tool.icon} size={12} />
      {tool.name}
    </span>
  ));

  const menuProps = {
    tools,
    onToggleTool,
    requireApproval,
    onToggleApproval,
    ...(onAddPhotos ? { onAddPhotos: () => fileRef.current?.click() } : {}),
  };

  const phonePlus = phone && (
    <ToolsMenu
      {...menuProps}
      placement="phone"
      iconSize={20}
      triggerClassName="grid size-9 place-items-center bg-[var(--m-plus)]"
      onOpenChange={onMenuOpenChange}
    />
  );

  const strip = photos.length > 0 && (
    <div className={`flex flex-wrap gap-2 ${phone ? "mb-2 px-1" : chatMode ? "mb-2.5" : "mb-3"}`}>
      {photos.map((photo, index) => (
        <span key={`${index}:${photo.name}`} className="relative">
          <button
            type="button"
            aria-label={`View image: ${photo.name}`}
            onClick={() => setShownPhoto(index)}
            className="ui-focus block size-16 overflow-hidden rounded-[12px] border border-input-line bg-card-icon-bg"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a photo still in the page */}
            <img src={photo.url} alt="" draggable={false} className="size-full object-cover" />
          </button>
          <button
            type="button"
            aria-label={`Remove ${photo.name}`}
            onClick={() => onRemovePhoto?.(index)}
            className="ui-focus absolute -right-1.5 -top-1.5 grid size-[22px] place-items-center rounded-full bg-btn text-btn-text after:absolute after:-inset-1.5"
          >
            <Icon name="close" size={12} />
          </button>
        </span>
      ))}
    </div>
  );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      onDragOver={(event) => {
        if (onAddPhotos && event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDrop={(event) => {
        if (take(event.dataTransfer.files)) event.preventDefault();
      }}
      {...watch}
      className="w-full"
    >
      {onAddPhotos && (
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            take(event.target.files);
            // the same photo can be chosen again
            event.target.value = "";
          }}
        />
      )}
      <PhotoViewer images={photos} index={shownPhoto} onIndex={setShownPhoto} onClose={() => setShownPhoto(null)} />
      {(phone || chatMode) && strip}
      {phone ? (
        <div className="relative">
          <div
            className={`flex min-h-12 items-end gap-3.5 border p-[5px] ${typing ? "pl-[17px]" : ""} ${INPUT_ROUND}`}
            style={{ background: "var(--m-input)", borderColor: "var(--m-input-line)" }}
          >
            {!typing && phonePlus}
            <div className="flex min-h-9 min-w-0 flex-1 items-center">{textarea}</div>
            {send}
          </div>
          {typing && (
            <div className="ui-fade-in mt-2 flex items-center justify-between">
              {phonePlus}
              {picker}
            </div>
          )}
        </div>
      ) : chatMode ? (
        <>
          <div className={`flex min-h-12 items-center border border-input-line bg-input py-[5px] pl-[18px] pr-3 ${INPUT_ROUND}`}>
            {textarea}
            {send}
          </div>
          <div className="mt-2.5 flex min-h-8 items-center gap-2">
            <ToolsMenu {...menuProps} placement="above" iconSize={18} triggerClassName="mr-1.5 ml-1" />
            {chips}
            <span className="flex-1" />
            {picker}
          </div>
        </>
      ) : (
        <div className={`relative border border-input-line bg-input px-[18px] py-[13px] ${INPUT_ROUND}`}>
          {strip}
          {textarea}
          <div className="flex items-center gap-2">
            <ToolsMenu {...menuProps} placement="below" iconSize={20} triggerClassName="mr-1.5" />
            {chips}
            <span className="flex-1" />
            {picker}
            {send}
          </div>
        </div>
      )}
    </form>
  );
}
