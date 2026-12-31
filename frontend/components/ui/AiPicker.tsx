"use client";

import Icon from "./icons";
import PopMenu from "./PopMenu";
import { AIS, chooseAi, LEVELS, useAiChoice, type AiChat } from "@/lib/aiChoice";
import { t, useLanguage } from "@/lib/businessWords";

/** Which AI answers and how much it thinks, beside the send button of both chats. */
export default function AiPicker({ chat, phone = false, className = "" }: { chat: AiChat; phone?: boolean; className?: string }) {
  const { ai, level } = useAiChoice(chat);
  const language = useLanguage();
  // only dYna Business has a second language
  const say = (text: string) => (chat === "business" ? t(text) : text);
  const aiName = AIS.find(({ id }) => id === ai)!.label;
  const levelName = LEVELS.find(({ id }) => id === level)!.label;
  return (
    <PopMenu
      label={`AI: ${aiName}, thinking: ${levelName}`}
      heading="AI"
      align="end"
      width={240}
      gap={12}
      triggerClassName={`ui-focus flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full text-text-secondary transition-colors duration-150 hover:bg-sel hover:text-text data-[open=true]:bg-sel data-[open=true]:text-text ${
        phone ? "relative -ml-2 -mr-1.5 px-1.5 after:absolute after:-inset-y-1 after:inset-x-0" : "px-2.5 text-[14px]"
      } ${className}`}
      items={[
        ...AIS.map(({ id, label, hint }) => ({
          label,
          hint: say(hint),
          checked: id === ai,
          keepOpen: true,
          onSelect: () => chooseAi(chat, { ai: id }),
        })),
        ...LEVELS.map(({ id, label, hint }, index) => ({
          label,
          hint: say(hint),
          checked: id === level,
          ...(index === 0 ? { separated: true, title: chat === "business" && language === "ur" ? "Kitna soche" : "Thinking" } : {}),
          onSelect: () => chooseAi(chat, { level: id }),
        })),
      ]}
    >
      {/* on a phone one above the other: the text needs the width */}
      <span className={phone ? "flex flex-col items-start text-[12px] leading-[15px]" : "contents"}>
        <span className="text-text">{aiName}</span>
        <span>{levelName}</span>
      </span>
      {/* the narrowest phones need the room for the text */}
      <span className="max-[374px]:hidden">
        <Icon name="chevronDown" size={14} />
      </span>
    </PopMenu>
  );
}
