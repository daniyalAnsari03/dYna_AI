import { getDefaultModelSettings, type Model, type ModelSettings } from "@openai/agents";
import { z } from "zod";

/** What a person can choose in the input of a chat. Nothing else is accepted: the price of a message depends on it. */
export const AIS = { luna: "gpt-6-luna", terra: "gpt-6.1-terra" } as const;
export const THINKING = ["low", "medium", "high"] as const;
export type Ai = keyof typeof AIS;
export type Thinking = (typeof THINKING)[number];

/** Both may be missing: then the message is answered with the usual AI and the usual thinking of that chat. */
export const aiChoiceShape = {
  ai: z.enum(["luna", "terra"]).optional(),
  thinking: z.enum(THINKING).optional(),
};
export type AiChoice = { ai?: Ai | undefined; thinking?: Thinking | undefined };

/** The settings of the SDK for this AI, with the chosen thinking. */
export function settingsFor(model: string | Model | undefined, thinking: Thinking = "low"): ModelSettings {
  const usual = getDefaultModelSettings(typeof model === "string" ? model : undefined);
  // the SDK does not know the effort of every newer model (gpt-6-luna); all of them get its text setting
  return usual.text === undefined ? usual : { ...usual, reasoning: { ...usual.reasoning, effort: thinking } };
}
