import type { PermissionRow, PermissionSetting } from "./repository.js";

/**
 * The 8 general database tools (plan B5, owner decision D1): names, the
 * model-facing descriptions (four parts: what, when, when not, returns),
 * the on-screen titles and the default permission of each (D3).
 */

export const DB_READ_TOOLS = [
  "list_tables",
  "describe_table",
  "show_rows",
  "count_rows",
  "sum_and_group",
] as const;
export const DB_WRITE_TOOLS = ["add_row", "update_row", "delete_row"] as const;
export const DB_TOOL_NAMES = [...DB_READ_TOOLS, ...DB_WRITE_TOOLS] as const;
export type DbToolName = (typeof DB_TOOL_NAMES)[number];
export type DbToolGroup = "read" | "write";

export const PERMISSION_SETTINGS = [
  "always_allow",
  "needs_approval",
  "always_ask",
  "blocked",
] as const satisfies readonly PermissionSetting[];

export function isDbToolName(value: string): value is DbToolName {
  return (DB_TOOL_NAMES as readonly string[]).includes(value);
}

export function toolGroup(name: DbToolName): DbToolGroup {
  return (DB_WRITE_TOOLS as readonly string[]).includes(name) ? "write" : "read";
}

/** D3: schema tools Always allow; data reads and writes ask; delete Blocked. */
export const DEFAULT_TOOL_SETTINGS: Readonly<Record<DbToolName, PermissionSetting>> = {
  list_tables: "always_allow",
  describe_table: "always_allow",
  show_rows: "needs_approval",
  count_rows: "needs_approval",
  sum_and_group: "needs_approval",
  add_row: "needs_approval",
  update_row: "needs_approval",
  delete_row: "blocked",
};

export const DB_TOOL_DESCRIPTIONS: Readonly<Record<DbToolName, string>> = {
  list_tables:
    "Lists the tables dYna can see in the connected database, with the owner's note for each. Use it first when you do not know which table holds the data. Do not use it to read rows. Returns table names, column counts and notes.",
  describe_table:
    "Shows the columns of one table: name, type, nullable, primary key. Use it before any other tool on a table whose columns you do not know. Do not use it to read data. Returns the column list and the owner's note.",
  show_rows:
    "Shows rows from one table with optional filters, sorting and a required limit. Use it to list or find specific rows, and to find the exact row before a change. Do not use it to count or total (use count_rows or sum_and_group). Returns up to the limit rows (max 100) with the chosen columns, says if more rows exist and gives the offset for the next page.",
  count_rows:
    "Counts rows in one table, optionally with filters. Use it for 'how many' questions. Do not use it to list rows. Returns one number and the filters used.",
  sum_and_group:
    "Calculates count, sum, average, min or max of one column, optionally grouped by a column or by day, week or month of a date column. Use it for totals, averages, best sellers and 'per month' questions, and twice with two date ranges to compare periods. Do not add numbers yourself from show_rows. Returns a small table of groups and values (max 100 groups).",
  add_row:
    "Inserts one new row into a table after the user approves. Use it only when the user clearly asked to add this row, after describe_table, with values the user gave or that you read; leave out columns nobody gave a value for. Do not use it to change an existing row. Returns the new row's primary key, or 'rejected' / 'Error: …'.",
  update_row:
    "Changes values of one existing row, found by its primary key, after the user approves. Always find the row with show_rows first, and send all columns that change in one call, without the ones that stay the same. Every new number needs a source: the user's words, a row, a search result or a calculation. Do not use it for many rows at once, and never fill a missing value with a guess. Returns old and new values, or 'rejected' / 'Error: …'.",
  delete_row:
    "Deletes one row, found by its primary key, after the user approves. Use it only when the user clearly asked to delete that exact row. Never use it on your own. Returns the deleted row's values, or 'rejected' / 'Error: …'.",
};

/** Titles and one-line descriptions for the Permissions tab (UI text). */
export const DB_TOOL_TITLES: Readonly<Record<DbToolName, { title: string; summary: string }>> = {
  list_tables: { title: "List tables", summary: "Show all tables dYna can see" },
  describe_table: { title: "Describe a table", summary: "Show the columns of one table" },
  show_rows: { title: "Show rows", summary: "Show rows from a table, with filters" },
  count_rows: { title: "Count rows", summary: "Count rows in a table" },
  sum_and_group: { title: "Sum and group", summary: "Totals, averages and per-month numbers" },
  add_row: { title: "Add a row", summary: "Insert a new row into a table" },
  update_row: {
    title: "Update a row",
    summary:
      "Change values of one existing row in a table. Always shows what will change before it runs and waits for your approval.",
  },
  delete_row: { title: "Delete a row", summary: "Remove one row from a table" },
};

/** Effective setting per tool: stored row, else the default. */
export function effectiveSettings(
  rows: readonly Pick<PermissionRow, "tool_name" | "setting">[],
): Record<DbToolName, PermissionSetting> {
  const result = { ...DEFAULT_TOOL_SETTINGS };
  for (const row of rows) {
    if (isDbToolName(row.tool_name)) result[row.tool_name] = row.setting;
  }
  return result;
}

/** R10: "Mixed" is only a label when a group's tools differ. */
export function groupLabel(
  settings: Readonly<Record<DbToolName, PermissionSetting>>,
  group: DbToolGroup,
): PermissionSetting | "mixed" {
  const names = group === "read" ? DB_READ_TOOLS : DB_WRITE_TOOLS;
  const values = new Set(names.map((name) => settings[name]));
  return values.size === 1 ? [...values][0]! : "mixed";
}

export function needsApprovalFor(setting: PermissionSetting): boolean {
  return setting === "needs_approval" || setting === "always_ask";
}

/** B7.6 and B7.1: per question limits, enforced in code. */
export const MAX_DB_TOOL_CALLS_PER_QUESTION = 40;
/** Table names, columns and counts are counted apart, so they never use up the reads. */
export const MAX_DB_LOOKUPS_PER_QUESTION = 60;
export const MAX_DB_WRITES_PER_MESSAGE = 5;
/** B4: max database tool calls per second per org. */
export const MAX_DB_CALLS_PER_SECOND = 5;
