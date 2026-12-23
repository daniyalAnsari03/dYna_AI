import type { SupabaseClient } from "../db/client.js";

export const MAX_ACTIVE_MEMORIES = 200;

export const MEMORY_CATEGORIES = [
  "preference",
  "profile",
  "instruction",
  "task_summary",
  "decision",
  "other",
] as const;

export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export const MEMORY_APPLIES_WHEN = [
  "always",
  "documents",
  "email",
  "chat",
] as const;

export type AppliesWhen = (typeof MEMORY_APPLIES_WHEN)[number];

export function isAppliesWhen(value: unknown): value is AppliesWhen {
  return (
    typeof value === "string" &&
    (MEMORY_APPLIES_WHEN as readonly string[]).includes(value)
  );
}

export type MemoryStatus = "pending" | "active";
export type MemorySource = "manual" | "suggested";
export type MemoryScope = "user" | "company" | "task" | "document";

export type MemoryRow = {
  id: string;
  user_id: string;
  scope: MemoryScope;
  category: MemoryCategory;
  applies_when: AppliesWhen;
  content: string;
  status: MemoryStatus;
  source: MemorySource;
  source_task_id: string | null;
  created_at: string;
  updated_at: string;
};

export type MemorySettingsRow = {
  user_id: string;
  enabled: boolean;
  allowed_categories: MemoryCategory[];
  updated_at: string;
};

export type ListMemoriesOptions = {
  status?: MemoryStatus;
  category?: MemoryCategory;
};

export type CreateMemoryInput = {
  user_id: string;
  content: string;
  category: MemoryCategory;
  applies_when?: AppliesWhen;
  status?: MemoryStatus;
  source?: MemorySource;
  scope?: MemoryScope;
  source_task_id?: string | null;
};

export type UpdateMemoryInput = {
  content: string;
  category: MemoryCategory;
  applies_when?: AppliesWhen;
};

export type UpsertSettingsInput = {
  enabled: boolean;
  allowed_categories: MemoryCategory[];
};

export class ActiveMemoryLimitError extends Error {
  constructor() {
    super(`A user can keep at most ${MAX_ACTIVE_MEMORIES} active memories.`);
    this.name = "ActiveMemoryLimitError";
  }
}

export interface MemoryRepository {
  listMemories(
    userId: string,
    options?: ListMemoriesOptions,
  ): Promise<MemoryRow[]>;
  createMemory(input: CreateMemoryInput): Promise<MemoryRow>;
  updateMemory(
    id: string,
    userId: string,
    input: UpdateMemoryInput,
  ): Promise<MemoryRow | null>;
  deleteMemory(id: string, userId: string): Promise<boolean>;
  deleteByCategory(userId: string, category: MemoryCategory): Promise<number>;
  approveMemory(id: string, userId: string): Promise<MemoryRow | null>;
  rejectMemory(id: string, userId: string): Promise<boolean>;
  getSettings(userId: string): Promise<MemorySettingsRow>;
  upsertSettings(
    userId: string,
    input: UpsertSettingsInput,
  ): Promise<MemorySettingsRow>;
}

const MEMORIES_TABLE = "user_memories";
const SETTINGS_TABLE = "memory_settings";
const MEMORY_COLUMNS =
  "id, user_id, scope, category, applies_when, content, status, source, source_task_id, created_at, updated_at";
const SETTINGS_COLUMNS = "user_id, enabled, allowed_categories, updated_at";

function dbError(context: string, error: { message: string; code: string }): Error {
  return new Error(`${context}: ${error.message} (code ${error.code})`);
}

/**
 * Memory storage backed by the two migration tables, using the same
 * service-role client as the task repository (RLS is enabled with no
 * policies). Every query filters by user_id; a null return means "missing or
 * not owned" and the caller must answer 404. The generated `search` column is
 * never selected, so it cannot leak into an API response.
 */
export class SupabaseMemoryRepository implements MemoryRepository {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async listMemories(
    userId: string,
    options: ListMemoriesOptions = {},
  ): Promise<MemoryRow[]> {
    let query = this.client
      .from(MEMORIES_TABLE)
      .select(MEMORY_COLUMNS)
      .eq("user_id", userId);
    if (options.status !== undefined) {
      query = query.eq("status", options.status);
    }
    if (options.category !== undefined) {
      query = query.eq("category", options.category);
    }
    const { data, error } = await query.order("created_at", {
      ascending: false,
    });
    if (error !== null) {
      throw dbError("listMemories failed", error);
    }
    return (data ?? []) as MemoryRow[];
  }

  async createMemory(input: CreateMemoryInput): Promise<MemoryRow> {
    const status = input.status ?? "active";
    if (status === "active" && (await this.countActive(input.user_id)) >= MAX_ACTIVE_MEMORIES) {
      throw new ActiveMemoryLimitError();
    }

    const { data, error } = await this.client
      .from(MEMORIES_TABLE)
      .insert({
        user_id: input.user_id,
        scope: input.scope ?? "user",
        category: input.category,
        applies_when: input.applies_when ?? "always",
        content: input.content,
        status,
        source: input.source ?? "manual",
        source_task_id: input.source_task_id ?? null,
      })
      .select(MEMORY_COLUMNS)
      .single();
    if (error !== null) {
      throw dbError("createMemory failed", error);
    }
    return data as MemoryRow;
  }

  async updateMemory(
    id: string,
    userId: string,
    input: UpdateMemoryInput,
  ): Promise<MemoryRow | null> {
    const { data, error } = await this.client
      .from(MEMORIES_TABLE)
      .update({
        content: input.content,
        category: input.category,
        ...(input.applies_when === undefined
          ? {}
          : { applies_when: input.applies_when }),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("user_id", userId)
      .select(MEMORY_COLUMNS)
      .maybeSingle();
    if (error !== null) {
      throw dbError("updateMemory failed", error);
    }
    return data === null || data === undefined ? null : (data as MemoryRow);
  }

  async deleteMemory(id: string, userId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from(MEMORIES_TABLE)
      .delete()
      .eq("id", id)
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();
    if (error !== null) {
      throw dbError("deleteMemory failed", error);
    }
    return data !== null && data !== undefined;
  }

  async deleteByCategory(
    userId: string,
    category: MemoryCategory,
  ): Promise<number> {
    const { data, error } = await this.client
      .from(MEMORIES_TABLE)
      .delete()
      .eq("user_id", userId)
      .eq("category", category)
      .select("id");
    if (error !== null) {
      throw dbError("deleteByCategory failed", error);
    }
    return Array.isArray(data) ? data.length : 0;
  }

  async approveMemory(id: string, userId: string): Promise<MemoryRow | null> {
    const pending = await this.getPendingMemory(id, userId);
    if (pending === null) return null;
    if ((await this.countActive(userId)) >= MAX_ACTIVE_MEMORIES) {
      throw new ActiveMemoryLimitError();
    }

    const { data, error } = await this.client
      .from(MEMORIES_TABLE)
      .update({
        status: "active",
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("user_id", userId)
      .eq("status", "pending")
      .select(MEMORY_COLUMNS)
      .maybeSingle();
    if (error !== null) {
      throw dbError("approveMemory failed", error);
    }
    return data === null || data === undefined ? null : (data as MemoryRow);
  }

  async rejectMemory(id: string, userId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from(MEMORIES_TABLE)
      .delete()
      .eq("id", id)
      .eq("user_id", userId)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (error !== null) {
      throw dbError("rejectMemory failed", error);
    }
    return data !== null && data !== undefined;
  }

  async getSettings(userId: string): Promise<MemorySettingsRow> {
    const { data, error } = await this.client
      .from(SETTINGS_TABLE)
      .select(SETTINGS_COLUMNS)
      .eq("user_id", userId)
      .maybeSingle();
    if (error !== null) {
      throw dbError("getSettings failed", error);
    }
    if (data === null || data === undefined) {
      return {
        user_id: userId,
        enabled: true,
        allowed_categories: [...MEMORY_CATEGORIES],
        updated_at: new Date().toISOString(),
      };
    }
    return data as MemorySettingsRow;
  }

  async upsertSettings(
    userId: string,
    input: UpsertSettingsInput,
  ): Promise<MemorySettingsRow> {
    const { data, error } = await this.client
      .from(SETTINGS_TABLE)
      .upsert({
        user_id: userId,
        enabled: input.enabled,
        allowed_categories: [...input.allowed_categories],
        updated_at: new Date().toISOString(),
      })
      .select(SETTINGS_COLUMNS)
      .single();
    if (error !== null) {
      throw dbError("upsertSettings failed", error);
    }
    return data as MemorySettingsRow;
  }

  private async countActive(userId: string): Promise<number> {
    const { data, error } = await this.client
      .from(MEMORIES_TABLE)
      .select("id")
      .eq("user_id", userId)
      .eq("status", "active");
    if (error !== null) {
      throw dbError("countActive failed", error);
    }
    return Array.isArray(data) ? data.length : 0;
  }

  private async getPendingMemory(
    id: string,
    userId: string,
  ): Promise<MemoryRow | null> {
    const { data, error } = await this.client
      .from(MEMORIES_TABLE)
      .select(MEMORY_COLUMNS)
      .eq("id", id)
      .eq("user_id", userId)
      .eq("status", "pending")
      .maybeSingle();
    if (error !== null) {
      throw dbError("getPendingMemory failed", error);
    }
    return data === null || data === undefined ? null : (data as MemoryRow);
  }
}
