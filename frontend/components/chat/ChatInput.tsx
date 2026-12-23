"use client";

import { useEffect, useRef } from "react";
import Icon from "@/components/ui/icons";
import { CHAT_COPY, TOOL_OPTIONS, type ToolName } from "./constants";
import ToolsMenu from "./ToolsMenu";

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
}: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const chatMode = mode === "chat";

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
      placeholder={chatMode ? CHAT_COPY.placeholderReply : CHAT_COPY.placeholder}
      aria-label={chatMode ? CHAT_COPY.placeholderReply : CHAT_COPY.placeholder}
      rows={1}
      disabled={busy || locked}
      className={`chat-scrollbar block w-full resize-none border-0 bg-transparent p-0 text-[16px] leading-[normal] text-text outline-none placeholder:text-text-secondary placeholder:opacity-100 ${
        phone ? "min-w-0 flex-1" : chatMode ? "min-w-0 flex-1 !py-[5px]" : "min-h-10"
      }`}
    />
  );

  const send = (
    <button
      type="submit"
      aria-label={CHAT_COPY.send}
      disabled={!goal.trim() || busy || locked}
      className={`ui-focus grid size-9 shrink-0 place-items-center rounded-full transition-[background-color,transform] duration-150 ease-out enabled:active:scale-95 ${
        phone ? "relative bg-m-btn text-m-btn-text after:absolute after:-inset-1" : "bg-btn text-btn-text enabled:hover:bg-btn-hover"
      }`}
    >
      <Icon name="arrowUp" size={phone ? 19 : 18} />
    </button>
  );

  const chips = TOOL_OPTIONS.filter((tool) => tools.includes(tool.name)).map((tool) => (
    <span key={tool.name} className="ui-chip">
      <Icon name={tool.icon} size={14} />
      {tool.name}
    </span>
  ));

  const menuProps = { tools, onToggleTool, requireApproval, onToggleApproval };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      className="w-full"
    >
      {phone ? (
        <div
          className="relative flex min-h-12 items-end gap-3.5 rounded-[24px] border p-[5px]"
          style={{ background: "var(--m-input)", borderColor: "var(--m-input-line)" }}
        >
          <ToolsMenu
            {...menuProps}
            placement="phone"
            iconSize={20}
            triggerClassName="grid size-9 place-items-center bg-[var(--m-plus)]"
            onOpenChange={onMenuOpenChange}
          />
          <div className="flex min-h-9 min-w-0 flex-1 items-center">{textarea}</div>
          {send}
        </div>
      ) : chatMode ? (
        <>
          <div className="flex min-h-12 items-center rounded-[20px] border border-input-line bg-input py-[5px] pl-[18px] pr-3">
            {textarea}
            {send}
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <ToolsMenu {...menuProps} placement="above" iconSize={18} triggerClassName="mr-1.5 ml-1" />
            {chips}
          </div>
        </>
      ) : (
        <div className="relative rounded-[18px] border border-input-line bg-input px-[18px] py-[13px]">
          {textarea}
          <div className="flex items-center gap-2">
            <ToolsMenu {...menuProps} placement="below" iconSize={20} triggerClassName="mr-1.5" />
            {chips}
            <span className="flex-1" />
            {send}
          </div>
        </div>
      )}
    </form>
  );
}
