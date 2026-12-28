/** An answer that is no result: what is wrong, in plain words, and what to do next. */
export type Problem = { problem: string; say: string; next: string; about?: StockQuestion };
/** For a form: of which product a thaan has to be chosen, how much of it and where it lies. The model does not get it. */
export type StockQuestion = {
  product_id: string; name: string; unit: string; need: number; place: string | null; given: readonly string[] | null;
  /** so many whole thaans were said, whatever their length */
  count: number | null;
};

export const problem = (code: string, say: string, next: string): Problem => ({ problem: code, say, next });

export const isProblem = (value: unknown): value is Problem =>
  typeof value === "object" && value !== null && typeof (value as Problem).problem === "string";
