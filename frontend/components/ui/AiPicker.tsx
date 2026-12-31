"use client";

import PopMenu from "./PopMenu";
import { SMALL_BUTTON } from "@/components/chat/chatSize";
import { AIS, chooseAi, LEVELS, useAiChoice, type AiChat } from "@/lib/aiChoice";
import { t, useLanguage } from "@/lib/businessWords";

/** Which AI answers and how much it thinks: small plain text in or under the input of both chats. */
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
      heading="OpenAI models"
      align="end"
      width={240}
      gap={8}
      keepFocus={phone}
      triggerClassName={`ui-focus relative shrink-0 whitespace-nowrap text-text-secondary transition-colors duration-150 after:absolute after:-inset-y-1.5 ${
        phone
          ? "flex h-7 items-center gap-1.5 rounded text-[12.5px] after:-inset-x-2 hover:text-text data-[open=true]:text-text"
          : `${SMALL_BUTTON} after:inset-x-0 hover:bg-sel data-[open=true]:bg-sel`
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
      <span className="text-text">{aiName}</span>
      <span>{levelName}</span>
    </PopMenu>
  );
}
