/** The sizes the normal dYna chat and the dYna Business chat share, so that both always look the same. */

/** The corners of every chat input. */
export const INPUT_ROUND = "rounded-[14px]";

export type PageSize = {
  /** room beside the text */
  side: string;
  /** the column of the text */
  text: string;
  /** room beside the input; on a phone the input stands over the page and has its own */
  inputSide: string;
  /** the column of the input */
  input: string;
};

/** An open chat. */
export const CHAT_SIZE: PageSize = {
  side: "max-lg:px-5 lg:px-10",
  text: "max-w-[900px] lg:px-[22px]",
  inputSide: "lg:px-10",
  input: "max-w-[900px]",
};

/** A chat without a message yet. */
export const NEW_CHAT_SIZE: PageSize = {
  side: "max-lg:px-5 lg:px-6",
  text: "max-w-[800px]",
  inputSide: "lg:px-6",
  input: "max-w-[800px]",
};
