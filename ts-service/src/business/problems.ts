/** An answer that is no result: what is wrong, in plain words, and what to do next. */
export type Problem = { problem: string; say: string; next: string };

export const problem = (code: string, say: string, next: string): Problem => ({ problem: code, say, next });

export const isProblem = (value: unknown): value is Problem =>
  typeof value === "object" && value !== null && typeof (value as Problem).problem === "string";
