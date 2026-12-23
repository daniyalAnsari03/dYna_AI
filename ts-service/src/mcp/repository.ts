import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { McpConnectionInsert, McpConnectionPatch, McpConnectionRow } from "./types.js";

/** Every method takes the owner, so a foreign id is the same as no id. */
export interface McpRepository {
  create(input: McpConnectionInsert): Promise<McpConnectionRow>;
  /** Newest first. */
  list(orgId: string): Promise<McpConnectionRow[]>;
  get(orgId: string, id: string): Promise<McpConnectionRow | null>;
  update(orgId: string, id: string, patch: McpConnectionPatch): Promise<McpConnectionRow | null>;
  remove(orgId: string, id: string): Promise<boolean>;
}

export class MemoryMcpRepository implements McpRepository {
  readonly rows = new Map<string, McpConnectionRow>();
  private order = 0;

  async create(input: McpConnectionInsert): Promise<McpConnectionRow> {
    const at = new Date(Date.now() + this.order++).toISOString();
    const row = { ...structuredClone(input), id: randomUUID(), created_at: at, updated_at: at };
    this.rows.set(row.id, row);
    return structuredClone(row);
  }

  async list(orgId: string): Promise<McpConnectionRow[]> {
    return [...this.rows.values()].filter((row) => row.org_id === orgId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).map((row) => structuredClone(row));
  }

  async get(orgId: string, id: string): Promise<McpConnectionRow | null> {
    const row = this.rows.get(id);
    return row === undefined || row.org_id !== orgId ? null : structuredClone(row);
  }

  async update(orgId: string, id: string, patch: McpConnectionPatch): Promise<McpConnectionRow | null> {
    const row = this.rows.get(id);
    if (row === undefined || row.org_id !== orgId) return null;
    Object.assign(row, structuredClone(patch), { updated_at: new Date().toISOString() });
    return structuredClone(row);
  }

  async remove(orgId: string, id: string): Promise<boolean> {
    return this.rows.get(id)?.org_id === orgId && this.rows.delete(id);
  }
}

const fail = (what: string, error: { message: string }): Error => new Error(`${what}: ${error.message}`);

export class SupabaseMcpRepository implements McpRepository {
  constructor(private readonly client: SupabaseClient) {}

  private table() {
    return this.client.from("mcp_connections");
  }

  async create(input: McpConnectionInsert): Promise<McpConnectionRow> {
    const { data, error } = await this.table().insert(input).select("*").single();
    if (error !== null) throw fail("create mcp connection", error);
    return data as McpConnectionRow;
  }

  async list(orgId: string): Promise<McpConnectionRow[]> {
    const { data, error } = await this.table().select("*").eq("org_id", orgId).order("created_at", { ascending: false });
    if (error !== null) throw fail("list mcp connections", error);
    return (data ?? []) as McpConnectionRow[];
  }

  async get(orgId: string, id: string): Promise<McpConnectionRow | null> {
    const { data, error } = await this.table().select("*").eq("org_id", orgId).eq("id", id).maybeSingle();
    if (error !== null) throw fail("get mcp connection", error);
    return (data as McpConnectionRow | null) ?? null;
  }

  async update(orgId: string, id: string, patch: McpConnectionPatch): Promise<McpConnectionRow | null> {
    const { data, error } = await this.table().update({ ...patch, updated_at: new Date().toISOString() })
      .eq("org_id", orgId).eq("id", id).select("*").maybeSingle();
    if (error !== null) throw fail("update mcp connection", error);
    return (data as McpConnectionRow | null) ?? null;
  }

  async remove(orgId: string, id: string): Promise<boolean> {
    const { data, error } = await this.table().delete().eq("org_id", orgId).eq("id", id).select("id");
    if (error !== null) throw fail("remove mcp connection", error);
    return (data ?? []).length > 0;
  }
}
