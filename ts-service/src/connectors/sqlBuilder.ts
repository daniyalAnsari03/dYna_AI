import type { ColumnInfo } from "./repository.js";

/**
 * Builds parameterised SQL from VALIDATED names only (plan B5): every table
 * and column comes from the stored catalog snapshot and is quoted as an
 * identifier; every value is a `$n` parameter. The model never writes SQL.
 */

export type VisibleTable = {
  /** Name the model uses: "orders" (public) or "sales.orders". */
  display: string;
  schema: string;
  name: string;
  /** Visible columns only (secret-looking columns removed). */
  columns: ColumnInfo[];
  primaryKey: string | null;
  note: string | null;
};

export const FILTER_OPS = [
  "=",
  "!=",
  "<",
  "<=",
  ">",
  ">=",
  "contains",
  "starts_with",
  "is_null",
  "not_null",
  "between",
] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

export type ScalarValue = string | number | boolean | null;
export type FilterValue = ScalarValue | Array<string | number>;
export type Filter = { column: string; op: FilterOp; value: FilterValue };

export type BuiltQuery = { text: string; params: unknown[] };

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

const SECRET_COLUMN_PATTERN = /(password|passwd|token|secret|api_?key|hash)/i;

/** B5: columns that look secret are never shown to dYna. */
export function isSecretColumn(name: string): boolean {
  return SECRET_COLUMN_PATTERN.test(name);
}

export function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

export function qualified(table: VisibleTable): string {
  return `${quoteIdent(table.schema)}.${quoteIdent(table.name)}`;
}

function column(table: VisibleTable, name: string): ColumnInfo {
  const found = table.columns.find((entry) => entry.name === name);
  if (found === undefined) {
    throw new InputError(`Column "${name}" is not in table ${table.display}.`);
  }
  return found;
}

export type TypeCategory = "number" | "text" | "boolean" | "date" | "timestamp" | "timestamptz" | "other";

export function typeCategory(type: string): TypeCategory {
  const t = type.toLowerCase();
  if (/^(smallint|integer|bigint|numeric|decimal|real|double precision|money)/.test(t)) return "number";
  if (t === "boolean") return "boolean";
  if (t === "date") return "date";
  if (t.startsWith("timestamp") && t.includes("with time zone")) return "timestamptz";
  if (t.startsWith("timestamp")) return "timestamp";
  if (/^(text|character|varchar|char|citext|uuid)/.test(t)) return "text";
  return "other";
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function checkValueType(info: ColumnInfo, value: ScalarValue, label: string): void {
  if (value === null) return;
  const category = typeCategory(info.type);
  if (category === "number" && typeof value === "string" && !/^-?\d+(\.\d+)?$/.test(value.trim())) {
    throw new InputError(`${label} "${info.name}" needs a number.`);
  }
  if (category === "boolean" && typeof value !== "boolean" && !/^(true|false)$/i.test(String(value))) {
    throw new InputError(`${label} "${info.name}" needs true or false.`);
  }
}

function whereClause(table: VisibleTable, filters: readonly Filter[], params: unknown[]): string {
  if (filters.length === 0) return "";
  const parts = filters.map((filter) => {
    const info = column(table, filter.column);
    const ident = quoteIdent(info.name);
    const push = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };
    switch (filter.op) {
      case "is_null":
        return `${ident} is null`;
      case "not_null":
        return `${ident} is not null`;
      case "contains":
      case "starts_with": {
        if (filter.value === null || Array.isArray(filter.value)) {
          throw new InputError(`Filter "${filter.op}" needs one text value.`);
        }
        const text = escapeLike(String(filter.value));
        return `${ident}::text ilike ${push(filter.op === "contains" ? `%${text}%` : `${text}%`)} escape '\\'`;
      }
      case "between": {
        if (!Array.isArray(filter.value) || filter.value.length !== 2) {
          throw new InputError('Filter "between" needs [from, to].');
        }
        const [from, to] = filter.value;
        return `${ident} between ${push(from)} and ${push(to)}`;
      }
      default: {
        if (filter.value === null || Array.isArray(filter.value)) {
          throw new InputError(`Filter "${filter.op}" needs one value (use is_null for empty).`);
        }
        checkValueType(info, filter.value, "Filter on");
        return `${ident} ${filter.op === "!=" ? "<>" : filter.op} ${push(filter.value)}`;
      }
    }
  });
  return ` where ${parts.join(" and ")}`;
}

/** Most rows one show_rows call may return; more rows are read with offset. */
export const MAX_SHOW_ROWS = 100;

export function buildShowRows(
  table: VisibleTable,
  input: {
    columns: readonly string[];
    filters: readonly Filter[];
    order_by: { column: string; direction: "asc" | "desc" } | null;
    limit: number;
    offset?: number | null;
  },
): BuiltQuery {
  const params: unknown[] = [];
  const columns = [...new Set(input.columns)].map((name) => quoteIdent(column(table, name).name));
  let text = `select ${columns.join(", ")} from ${qualified(table)}`;
  text += whereClause(table, input.filters, params);
  const order: string[] = [];
  if (input.order_by !== null) {
    const info = column(table, input.order_by.column);
    order.push(`${quoteIdent(info.name)} ${input.order_by.direction === "desc" ? "desc" : "asc"} nulls last`);
  }
  // Equal values have no fixed order, so without the key a page could repeat or skip rows.
  if (table.primaryKey !== null && table.primaryKey !== input.order_by?.column) order.push(quoteIdent(table.primaryKey));
  if (order.length > 0) text += ` order by ${order.join(", ")}`;
  // One extra row tells us whether more rows exist.
  text += ` limit ${Math.max(1, Math.min(MAX_SHOW_ROWS, Math.trunc(input.limit))) + 1}`;
  const offset = Math.max(0, Math.trunc(input.offset ?? 0));
  if (offset > 0) text += ` offset ${offset}`;
  return { text, params };
}

export function buildCountRows(table: VisibleTable, filters: readonly Filter[]): BuiltQuery {
  const params: unknown[] = [];
  return {
    text: `select count(*)::bigint as count from ${qualified(table)}${whereClause(table, filters, params)}`,
    params,
  };
}

export const MEASURES = ["count", "sum", "avg", "min", "max"] as const;
export type Measure = (typeof MEASURES)[number];
export const PERIODS = ["day", "week", "month", "year"] as const;
export type Period = (typeof PERIODS)[number];
export const MAX_GROUPS = 100;

export function buildSumAndGroup(
  table: VisibleTable,
  input: {
    measure: Measure;
    column: string | null;
    group_by: string | null;
    period: Period | null;
    filters: readonly Filter[];
  },
  timeZone: string,
): BuiltQuery {
  const params: unknown[] = [];
  let valueExpr: string;
  if (input.measure === "count") {
    valueExpr = "count(*)::bigint";
  } else {
    if (input.column === null) throw new InputError(`Measure "${input.measure}" needs a column.`);
    const info = column(table, input.column);
    const category = typeCategory(info.type);
    if ((input.measure === "sum" || input.measure === "avg") && category !== "number") {
      throw new InputError(`Column "${info.name}" is not a number column, so ${input.measure} is not possible.`);
    }
    valueExpr = `${input.measure}(${quoteIdent(info.name)})`;
  }
  if (input.period !== null && input.group_by === null) {
    throw new InputError("period needs a date group_by column.");
  }
  let groupExpr: string | null = null;
  if (input.group_by !== null) {
    const info = column(table, input.group_by);
    const ident = quoteIdent(info.name);
    if (input.period !== null) {
      const category = typeCategory(info.type);
      if (category !== "date" && category !== "timestamp" && category !== "timestamptz") {
        throw new InputError(`Column "${info.name}" is not a date column, so period is not possible.`);
      }
      // period comes from a fixed enum, so it is safe as a literal.
      if (category === "timestamptz") {
        params.push(timeZone);
        groupExpr = `to_char(date_trunc('${input.period}', ${ident} at time zone $${params.length}), 'YYYY-MM-DD')`;
      } else {
        groupExpr = `to_char(date_trunc('${input.period}', ${ident}::timestamp), 'YYYY-MM-DD')`;
      }
    } else {
      groupExpr = `${ident}::text`;
    }
  }
  const where = whereClause(table, input.filters, params);
  if (groupExpr === null) {
    return { text: `select ${valueExpr} as value from ${qualified(table)}${where}`, params };
  }
  return {
    text:
      `select ${groupExpr} as "group", ${valueExpr} as value from ${qualified(table)}${where}` +
      ` group by 1 order by 1 nulls last limit ${MAX_GROUPS + 1}`,
    params,
  };
}

export type ColumnValue = { column: string; value: ScalarValue };

function writable(table: VisibleTable): string {
  if (table.primaryKey === null) {
    throw new InputError(`Table ${table.display} has no single-column primary key, so dYna cannot change it.`);
  }
  return table.primaryKey;
}

function valueMap(table: VisibleTable, values: readonly ColumnValue[], allowPk: boolean): ColumnValue[] {
  const seen = new Set<string>();
  const pk = table.primaryKey;
  return values.map((entry) => {
    const info = column(table, entry.column);
    if (seen.has(info.name)) throw new InputError(`Column "${info.name}" is given twice.`);
    seen.add(info.name);
    if (!allowPk && info.name === pk) throw new InputError("The primary key cannot be changed.");
    checkValueType(info, entry.value, "Column");
    return { column: info.name, value: entry.value };
  });
}

function returningList(table: VisibleTable): string {
  return table.columns.map((entry) => quoteIdent(entry.name)).join(", ");
}

export function buildSelectForUpdate(table: VisibleTable, id: string | number, lock: boolean): BuiltQuery {
  const pk = writable(table);
  return {
    text: `select ${returningList(table)} from ${qualified(table)} where ${quoteIdent(pk)} = $1 limit 2${lock ? " for update" : ""}`,
    params: [id],
  };
}

export function buildInsert(table: VisibleTable, values: readonly ColumnValue[]): BuiltQuery {
  writable(table);
  const checked = valueMap(table, values, true);
  if (checked.length === 0) throw new InputError("Give at least one column value.");
  return {
    text:
      `insert into ${qualified(table)} (${checked.map((entry) => quoteIdent(entry.column)).join(", ")}) ` +
      `values (${checked.map((_, index) => `$${index + 1}`).join(", ")}) returning ${returningList(table)}`,
    params: checked.map((entry) => entry.value),
  };
}

export function buildUpdate(table: VisibleTable, id: string | number, values: readonly ColumnValue[]): BuiltQuery {
  const pk = writable(table);
  const checked = valueMap(table, values, false);
  if (checked.length === 0) throw new InputError("Give at least one column to change.");
  const sets = checked.map((entry, index) => `${quoteIdent(entry.column)} = $${index + 1}`);
  return {
    text:
      `update ${qualified(table)} set ${sets.join(", ")} where ${quoteIdent(pk)} = $${checked.length + 1} ` +
      `returning ${returningList(table)}`,
    params: [...checked.map((entry) => entry.value), id],
  };
}

export function buildDelete(table: VisibleTable, id: string | number): BuiltQuery {
  const pk = writable(table);
  return {
    text: `delete from ${qualified(table)} where ${quoteIdent(pk)} = $1 returning ${returningList(table)}`,
    params: [id],
  };
}
