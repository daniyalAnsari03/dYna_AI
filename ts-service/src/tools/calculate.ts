import { tool } from "@openai/agents";
import { z } from "zod";

/** Exact sums for figures read from a photo, so the model never adds up in its head. */

export const CALCULATE_TOOL_NAME = "calculate";

/** Numbers, earlier ids, + - * / ( ) and %; null when it cannot be read. */
function evaluate(formula: string, known: ReadonlyMap<string, number>): number | null {
  const text = formula.replace(/(?<=\d),(?=\d{2,3}\b)/gu, "");
  const tokens = text.match(/\d+(?:\.\d+)?|[A-Za-z_]\w*|[-+*/()%]|\S/gu) ?? [];
  let at = 0;
  const factor = (): number => {
    const token = tokens[at++];
    let value: number;
    if (token === "-") return -factor();
    if (token === "(") {
      value = sum();
      if (tokens[at++] !== ")") return Number.NaN;
    } else if (token !== undefined && /^\d/u.test(token)) value = Number(token);
    else value = known.get(token ?? "") ?? Number.NaN;
    while (tokens[at] === "%") {
      at += 1;
      value /= 100;
    }
    return value;
  };
  const product = (): number => {
    let value = factor();
    while (tokens[at] === "*" || tokens[at] === "/") value = tokens[at++] === "*" ? value * factor() : value / factor();
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (tokens[at] === "+" || tokens[at] === "-") value = tokens[at++] === "+" ? value + product() : value - product();
    return value;
  };
  const result = sum();
  return at === tokens.length && Number.isFinite(result) ? result : null;
}

const round = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

type Row = { id: string; formula: string; written: number | null };

export function calculateRows(rows: readonly Row[]): string {
  const known = new Map<string, number>();
  return rows
    .map(({ id, formula, written }) => {
      const value = evaluate(formula, known);
      if (value === null) return `${id}: could not be calculated`;
      known.set(id, value);
      const differs = written !== null && Math.abs(round(value) - written) >= 1;
      return `${id} = ${round(value)}${differs ? ` (written ${written}: DIFFERENT by ${round(written - value)})` : ""}`;
    })
    .join("\n");
}

const parameters = z
  .object({
    rows: z
      .array(
        z.object({
          id: z.string().max(20).describe("Short name without spaces, for example L1 or grocery."),
          formula: z.string().max(2000).describe("Numbers, ids of rows above, + - * / ( ) %. Example: 14*2780*(1-3%) or L1+L2+L6"),
          written: z.number().nullable().describe("The figure written in the image for this row, else null."),
        }),
      )
      .min(1)
      .max(200),
  })
  .strict();

export function createCalculateTool() {
  return tool({
    name: CALCULATE_TOOL_NAME,
    description:
      "Calculates exactly. Send all lines in one call: each line first, then totals that use the ids. It says where a written figure is different.",
    parameters,
    execute: async ({ rows }: z.infer<typeof parameters>): Promise<string> => calculateRows(rows),
    errorFunction: () => "Error: the calculation failed.",
  });
}
