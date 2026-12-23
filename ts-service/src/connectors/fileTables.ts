import type { JsonValue, ToolCallRow } from "../db/repository.js";
import type { DataColumn, DataTable, FileData } from "../files/dataTables.js";
import { namedTables, tablesForFile } from "../memory/taskKind.js";
import { FILE_HELD_BACK } from "../tools/fileSupport.js";
import { tableTitle } from "./dataCard.js";
import type { DbToolContext } from "./dbTools.js";
import { heldTables, readTable, type HeldTable } from "./fileRows.js";
import { MAX_SHOW_ROWS, type VisibleTable } from "./sqlBuilder.js";
import { effectiveSettings, needsApprovalFor } from "./toolSpecs.js";

/**
 * The tables a file must hold when the user asked for the data itself. The
 * rows come from the database reads and not from what the model writes, so a
 * file can never tell "32 products" without the products.
 */

/** Whole texts (policies, descriptions), not only their first part. */
const CELL_CHARS = 8_000;
const COLUMNS_PER_READ = 20;
const MAX_READS = 6;

/** Names that hold access data, also where the column list did not catch them. */
const SECRET_NAME = /(?:pass(?:word|wd|code|phrase)|token|secret|api_?key|private_?key|hash|salt|credential|otp|cvv|(?:^|_)pin(?:_|$))/iu;
const SECRET_VALUE = /^(?:\$2[abxy]?\$\d{2}\$|\$argon2|\$scrypt\$|\$pbkdf2|eyJ[\w-]{8,}\.[\w-]+\.|(?:sk|pk|rk|sb|whsec|ghp|gho|xox[abp])[_-][\w-]{16,}|-----BEGIN )/u;

export function withoutSecrets(value: JsonValue): JsonValue {
  if (typeof value === "string") {
    const text = value.trim();
    if (SECRET_VALUE.test(text)) return "(hidden)";
    if (!/^[[{]/u.test(text)) return value;
    try {
      const parsed = JSON.parse(text) as JsonValue;
      const clean = withoutSecrets(parsed);
      return JSON.stringify(clean) === JSON.stringify(parsed) ? value : JSON.stringify(clean);
    } catch {
      return value;
    }
  }
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !SECRET_NAME.test(key)).map(([key, entry]) => [key, withoutSecrets(entry as JsonValue)]),
  );
}

const wasCut = (held: HeldTable): boolean =>
  held.shortened === true || held.rows.some((row) => Object.values(row).some((value) => typeof value === "string" && /… \[(?:text )?cut at \d+ characters\]$/u.test(value)));

/** "order_items" belongs to "orders": the items of an order are part of it. */
function partsOf(parent: VisibleTable, tables: readonly VisibleTable[]): VisibleTable[] {
  const one = parent.name.replace(/ies$/u, "y").replace(/s$/u, "");
  return tables.filter((table) => table !== parent && table.name.startsWith(`${one}_`) && table.columns.some((column) => column.name === `${one}_id`));
}

/** "category_id" is shown as the name of the category, when that table is known. */
function links(table: VisibleTable, known: readonly HeldTable[]): Map<string, Map<string, string>> {
  const found = new Map<string, Map<string, string>>();
  for (const column of table.columns) {
    if (!column.name.endsWith("_id")) continue;
    const one = column.name.slice(0, -3);
    const names = [one, `${one}s`, one.replace(/y$/u, "ies")];
    const other = known.find((entry) => entry.table.display !== table.display && names.includes(entry.table.name));
    const key = other?.table.primaryKey;
    if (other === undefined || key === null || key === undefined) continue;
    const label = ["name", "title", "full_name", `${one}_number`, "number"].find((name) => other.table.columns.some((entry) => entry.name === name));
    if (label !== undefined) found.set(column.name, new Map(other.rows.map((row) => [String(row[key]), String(row[label] ?? "")])));
  }
  return found;
}

export function fileTables(
  ctx: DbToolContext,
  readCalls: () => Promise<readonly ToolCallRow[]>,
  goal: string,
  earlierGoals: readonly string[] = [],
): (file: { text: string; headings: string[] }) => Promise<FileData | null> {
  let heldBack = false;
  return async ({ text, headings }) => {
    const calls = await readCalls();
    const mine = heldTables(calls.filter((call) => call.task_id === ctx.taskId), ctx.connection.name, ctx.tables);
    const chat = heldTables(calls, ctx.connection.name, ctx.tables);
    const wish = tablesForFile(goal, earlierGoals, ctx.connection.name, ctx.tables.map((table) => table.display));
    let wanted = wish.tables;
    // the agent read other tables of this message, but not this one: the chat shows it as well
    const asked = mine.length === 0 ? [] : tablesForFile(goal, [], ctx.connection.name, ctx.tables.map((table) => table.display)).tables;
    if (wish.all) wanted = (mine.length > 0 ? mine : chat).map((entry) => entry.table.display);
    else if (wanted.length === 0 && wish.data) {
      // nothing was named, but the file itself only tells how many rows there are
      wanted = chat
        .filter((entry) => entry.rows.length > 0 && headings.some((heading) => namedTables(heading, [entry.table.display]).length > 0) &&
          new RegExp(`(?<!\\d)${entry.rows.length}(?!\\d)[^.\\n]{0,40}(?:records?|rows?|entries)`, "iu").test(text))
        .map((entry) => entry.table.display);
    }
    if (wanted.length === 0) return null;

    const main = ctx.tables.filter((table) => wanted.includes(table.display));
    const parts = main.flatMap((table) => partsOf(table, ctx.tables)).filter((table) => !main.includes(table));
    // read again: the user may have changed a permission during this run
    const settings = effectiveSettings(await ctx.service.repo.listPermissions(ctx.orgId, ctx.connection.id));
    const now: DbToolContext = { ...ctx, settings, cellChars: CELL_CHARS, listTitle: () => null };
    const withCard = (table: VisibleTable): DbToolContext => ({
      ...now,
      listTitle: () => tableTitle(table.display),
      onToolCall: (record) => ctx.onToolCall?.(record.card?.kind === "table"
        ? { ...record, card: { ...record.card, rows: record.card.rows.map((row) => withoutSecrets(row) as Record<string, JsonValue>) } }
        : record),
    });
    // a read that needs the user's approval is never done here
    const mayRead = settings.show_rows !== "blocked" && !needsApprovalFor(settings.show_rows);

    const load = async (table: VisibleTable): Promise<HeldTable | null> => {
      const same = (entry: HeldTable) => entry.table.display === table.display;
      const before = mine.find(same);
      const complete = before !== undefined && !before.more && !wasCut(before) && table.columns.every((column) => SECRET_NAME.test(column.name) || before.columns.includes(column.name));
      const fallback = before ?? chat.find(same) ?? null;
      if (complete || !mayRead) return fallback;
      const rows = new Map<string, Record<string, JsonValue>>();
      const all = table.columns.map((column) => column.name).filter((name) => name === table.primaryKey || !SECRET_NAME.test(name));
      const read = new Set<string>();
      const key = table.primaryKey;
      let more = false;
      const showCard = before === undefined && asked.includes(table.display);
      const step = COLUMNS_PER_READ - 1;
      for (let at = 0; at < all.length; at += step) {
        // columns of a later read can only be put to their rows by the key
        if (at > 0 && key === null) break;
        const some = all.slice(at, at + step);
        const columns = key === null || some.includes(key) ? some : [key, ...some];
        let offset = 0;
        for (let round = 0; ; round += 1) {
          const got = await readTable(showCard && at === 0 ? withCard(table) : now, "show_rows", {
            table: table.display, columns, filters: [], order_by: key === null ? null : { column: key, direction: "asc" },
            limit: MAX_SHOW_ROWS, offset: offset === 0 ? null : offset, card_title: null,
          }, true);
          if (got === null) {
            // the columns that came are kept; the file names the others
            const part = { table, rows: [...rows.values()], columns: [...read], more };
            return fallback !== null && fallback.columns.length >= read.size ? fallback : read.size > 0 ? part : null;
          }
          for (const record of got.records) {
            for (const [index, row] of ((record.kept ?? (record.card?.kind === "table" ? record.card.rows : [])) as Record<string, JsonValue>[]).entries()) {
              const id = key === null ? String(offset + index) : String(row[key]);
              rows.set(id, { ...rows.get(id), ...row });
            }
            offset += Number(record.response.rows_returned ?? 0);
          }
          const last = got.records.at(-1)!;
          if (last.response.more_rows !== true || Number(last.response.rows_returned ?? 0) === 0) break;
          if (round + 1 >= MAX_READS) {
            more = true;
            break;
          }
        }
        for (const name of columns) read.add(name);
      }
      return { table, rows: [...rows.values()], columns: [...read], more };
    };

    const loaded: HeldTable[] = [];
    const missing: string[] = [];
    for (const table of [...main, ...parts]) {
      const got = await load(table);
      if (got === null) missing.push(table.display);
      else loaded.push(got);
    }
    if (missing.length > 0 && !heldBack) {
      heldBack = true;
      return {
        tables: [], missing,
        hold: `${FILE_HELD_BACK}\n\nThe rows of these tables were not read: ${missing.join(", ")}. ` +
          (settings.show_rows === "blocked"
            ? "Reading rows is blocked by the owner. Tell the user this; the file can only hold what was read."
            : "Ask the database for all rows of them first (the user's approval card may appear), then call the same file tool again."),
      };
    }
    if (main.every((table) => missing.includes(table.display))) {
      return {
        tables: [], missing,
        hold: `Error: the file was not made. The user asked for the data, but no rows of ${missing.join(", ")} could be read. Tell the user this.`,
      };
    }
    const known = [...loaded, ...chat.filter((entry) => !loaded.some((other) => other.table.display === entry.table.display))];
    const tables = [...main, ...parts].flatMap((table): DataTable[] => {
      const got = loaded.find((entry) => entry.table.display === table.display);
      if (got === undefined) return [];
      const named = links(table, known);
      const columns = table.columns
        .filter((column) => got.columns.includes(column.name) && !SECRET_NAME.test(column.name))
        .map((column): DataColumn => ({ name: column.name, type: column.type, key: column.name === table.primaryKey, named: named.has(column.name) }));
      const rows = got.rows.map((row) => Object.fromEntries(columns.map((column) => {
        const value = withoutSecrets(row[column.name] ?? null);
        return [column.name, named.get(column.name)?.get(String(value)) ?? value];
      })));
      const unread = table.columns.map((column) => column.name).filter((name) => !got.columns.includes(name) && !SECRET_NAME.test(name));
      return [{ name: table.display, columns, rows, more: got.more, ...(unread.length > 0 ? { unread } : {}), allData: wish.all || wish.data, part: parts.includes(table) }];
    });
    return { tables, missing, hold: null };
  };
}
