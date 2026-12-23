import type { SqlSession } from "./driver.js";
import type { ColumnInfo, TableSnapshot } from "./repository.js";

/**
 * Reads the user's database catalog (plan B9.3) in a read-only transaction.
 * Only ordinary tables in user schemas; the schemas of Postgres itself and,
 * on Supabase, its internal ones (auth, storage, ...) are skipped so dYna
 * never sees or changes them. Elsewhere "auth" or "storage" is user data.
 */

export const MAX_CATALOG_TABLES = 200;
export const MAX_COLUMNS_PER_TABLE = 100;

export const SYSTEM_SCHEMAS = ["pg_catalog", "information_schema", "pg_toast", "neon_auth"] as const;

export const SUPABASE_SCHEMAS = [
  "auth",
  "storage",
  "extensions",
  "realtime",
  "graphql",
  "graphql_public",
  "vault",
  "pgsodium",
  "pgsodium_masks",
  "supabase_functions",
  "supabase_migrations",
  "net",
  "cron",
  "pgbouncer",
  "_realtime",
  "_analytics",
] as const;

const TABLES_SQL = `
select c.oid::bigint as oid, n.nspname as schema_name, c.relname as table_name
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
 where c.relkind in ('r', 'p')
   and not (n.nspname = any($1::text[]))
   and n.nspname not like 'pg_temp%'
   and n.nspname not like 'pg_toast%'
 order by n.nspname, c.relname
 limit ${MAX_CATALOG_TABLES}`;

const COLUMNS_SQL = `
select a.attrelid::bigint as oid,
       a.attname as name,
       pg_catalog.format_type(a.atttypid, a.atttypmod) as type,
       not a.attnotnull as nullable,
       a.attnum as position
  from pg_catalog.pg_attribute a
 where a.attrelid = any($1::bigint[])
   and a.attnum > 0
   and not a.attisdropped
 order by a.attrelid, a.attnum`;

const PRIMARY_KEYS_SQL = `
select i.indrelid::bigint as oid, a.attname as name
  from pg_catalog.pg_index i
  join pg_catalog.pg_attribute a
    on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
 where i.indisprimary
   and i.indrelid = any($1::bigint[])`;

export async function readCatalog(session: SqlSession, supabase: boolean): Promise<TableSnapshot[]> {
  const skipped = supabase ? [...SYSTEM_SCHEMAS, ...SUPABASE_SCHEMAS] : [...SYSTEM_SCHEMAS];
  const tables = await session.query(TABLES_SQL, [skipped]);
  if (tables.rows.length === 0) return [];
  const oids = tables.rows.map((row) => String(row.oid));
  const [columns, keys] = await Promise.all([
    session.query(COLUMNS_SQL, [oids]),
    session.query(PRIMARY_KEYS_SQL, [oids]),
  ]);
  const keysByOid = new Map<string, string[]>();
  for (const row of keys.rows) {
    const oid = String(row.oid);
    keysByOid.set(oid, [...(keysByOid.get(oid) ?? []), String(row.name)]);
  }
  const columnsByOid = new Map<string, ColumnInfo[]>();
  for (const row of columns.rows) {
    const oid = String(row.oid);
    const list = columnsByOid.get(oid) ?? [];
    if (list.length >= MAX_COLUMNS_PER_TABLE) continue;
    const name = String(row.name);
    list.push({
      name,
      type: String(row.type),
      nullable: row.nullable === true,
      is_primary_key: (keysByOid.get(oid) ?? []).includes(name),
    });
    columnsByOid.set(oid, list);
  }
  return tables.rows.map((row) => {
    const oid = String(row.oid);
    const pk = keysByOid.get(oid) ?? [];
    return {
      schema_name: String(row.schema_name),
      table_name: String(row.table_name),
      columns: columnsByOid.get(oid) ?? [],
      primary_key_column: pk.length === 1 ? pk[0]! : null,
    };
  });
}

/** Name the model sees: "orders" in public, "sales.orders" elsewhere. */
export function displayTableName(table: Pick<TableSnapshot, "schema_name" | "table_name">): string {
  return table.schema_name === "public" ? table.table_name : `${table.schema_name}.${table.table_name}`;
}
