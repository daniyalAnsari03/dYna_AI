import type { MarketplaceTool, TeamTool } from "../agents/templates.js";
import { MARKETPLACE_TOOL_NAMES } from "../agents/templates.js";
import type { SupabaseClient } from "../db/client.js";
import {
  marketplaceCategorySchema,
  type CatalogEntry,
  type MarketplaceCategory,
} from "./validation.js";

export type CatalogSummary = Omit<CatalogEntry, "instructions" | "is_active">;
export type CatalogDetail = CatalogEntry;

export type InstalledAgent = {
  key: string;
  name: string;
  category: MarketplaceCategory;
  enabled: boolean;
  custom_instructions: string | null;
  installed_version: number;
  catalog_version: number;
  stale: boolean;
  installed_at: string;
};

export type EligibleMarketplaceAgent = {
  key: string;
  name: string;
  category: MarketplaceCategory;
  description: string;
  responsibilities: readonly string[];
  instructions: string;
  customInstructions: string | null;
  allowedTools: TeamTool[];
};

export type InstallPatch = {
  enabled?: boolean;
  custom_instructions?: string | null;
};

export type InstallOutcome =
  | { kind: "created"; row: InstalledAgent }
  | { kind: "already_installed" }
  | { kind: "not_found" };

export interface MarketplaceRepository {
  listCatalog(
    category?: MarketplaceCategory,
    search?: string,
  ): Promise<CatalogSummary[]>;
  getCatalog(key: string): Promise<CatalogDetail | null>;
  listInstalled(userId: string): Promise<InstalledAgent[]>;
  getInstalled(userId: string, key: string): Promise<InstalledAgent | null>;
  install(
    userId: string,
    key: string,
    customInstructions: string | null,
  ): Promise<InstallOutcome>;
  updateInstall(
    userId: string,
    key: string,
    patch: InstallPatch,
  ): Promise<InstalledAgent | null>;
  removeInstall(userId: string, key: string): Promise<boolean>;
  /** Enabled, active, version-matched installs for one user, read per task. */
  listEligible(userId: string): Promise<EligibleMarketplaceAgent[]>;
}

const CATALOG_LIST_COLUMNS =
  "key, name, category, description, responsibilities, example_tasks, allowed_tools, version";
const CATALOG_DETAIL_COLUMNS = `${CATALOG_LIST_COLUMNS}, instructions, is_active`;
const INSTALL_COLUMNS =
  "agent_key, enabled, custom_instructions, installed_version, installed_at";

type CatalogRow = {
  key: string;
  name: string;
  category: string;
  description: string;
  responsibilities: unknown;
  example_tasks: unknown;
  allowed_tools: unknown;
  instructions: string;
  version: number;
  is_active: boolean;
};

type InstallRow = {
  agent_key: string;
  enabled: boolean;
  custom_instructions: string | null;
  installed_version: number;
  installed_at: string;
};

type PostgrestFailure = { message: string; code?: string };

function dbError(context: string, error: PostgrestFailure): Error {
  return new Error(`${context} failed: ${error.message} (code ${error.code ?? "unknown"})`);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function teamTools(value: unknown): MarketplaceTool[] {
  const candidate = stringArray(value);
  return MARKETPLACE_TOOL_NAMES.filter((tool) => candidate.includes(tool));
}

function categoryOf(value: unknown): MarketplaceCategory {
  return marketplaceCategorySchema.parse(value);
}

function toSummary(row: CatalogRow): CatalogSummary {
  return {
    key: row.key,
    name: row.name,
    category: categoryOf(row.category),
    description: row.description,
    responsibilities: stringArray(row.responsibilities),
    example_tasks: stringArray(row.example_tasks),
    allowed_tools: teamTools(row.allowed_tools),
    version: row.version,
  };
}

function toDetail(row: CatalogRow): CatalogDetail {
  return { ...toSummary(row), instructions: row.instructions, is_active: row.is_active };
}

function toInstalled(row: InstallRow, catalog: CatalogRow): InstalledAgent {
  return {
    key: row.agent_key,
    name: catalog.name,
    category: categoryOf(catalog.category),
    enabled: row.enabled,
    custom_instructions: row.custom_instructions,
    installed_version: row.installed_version,
    catalog_version: catalog.version,
    stale: row.installed_version !== catalog.version,
    installed_at: row.installed_at,
  };
}

export class SupabaseMarketplaceRepository implements MarketplaceRepository {
  constructor(private readonly client: SupabaseClient) {}

  async listCatalog(
    category?: MarketplaceCategory,
    search?: string,
  ): Promise<CatalogSummary[]> {
    let query = this.client
      .from("marketplace_agents")
      .select(CATALOG_LIST_COLUMNS)
      .eq("is_active", true);
    if (category !== undefined) {
      query = query.eq("category", category);
    }
    const { data, error } = await query;
    if (error) {
      throw dbError("listCatalog", error);
    }
    const rows = (data ?? []) as unknown as CatalogRow[];
    const needle = search?.trim().toLocaleLowerCase();
    const filtered =
      needle === undefined || needle.length === 0
        ? rows
        : rows.filter((row) =>
            `${row.key} ${row.name} ${row.description}`
              .toLocaleLowerCase()
              .includes(needle),
          );
    return filtered.map(toSummary);
  }

  async getCatalog(key: string): Promise<CatalogDetail | null> {
    const { data, error } = await this.client
      .from("marketplace_agents")
      .select(CATALOG_DETAIL_COLUMNS)
      .eq("key", key)
      .eq("is_active", true)
      .maybeSingle();
    if (error) {
      throw dbError("getCatalog", error);
    }
    return data === null ? null : toDetail(data as unknown as CatalogRow);
  }

  private async loadCatalog(key: string): Promise<CatalogRow | null> {
    const { data, error } = await this.client
      .from("marketplace_agents")
      .select(CATALOG_DETAIL_COLUMNS)
      .eq("key", key)
      .maybeSingle();
    if (error) {
      throw dbError("loadCatalog", error);
    }
    return data === null ? null : (data as unknown as CatalogRow);
  }

  private async loadInstall(
    userId: string,
    key: string,
  ): Promise<InstallRow | null> {
    const { data, error } = await this.client
      .from("user_installed_agents")
      .select(INSTALL_COLUMNS)
      .eq("user_id", userId)
      .eq("agent_key", key)
      .maybeSingle();
    if (error) {
      throw dbError("loadInstall", error);
    }
    return data === null ? null : (data as unknown as InstallRow);
  }

  private async composeInstalled(
    row: InstallRow,
    catalog: CatalogRow,
  ): Promise<InstalledAgent> {
    return toInstalled(row, catalog);
  }

  async listInstalled(userId: string): Promise<InstalledAgent[]> {
    const { data, error } = await this.client
      .from("user_installed_agents")
      .select(INSTALL_COLUMNS)
      .eq("user_id", userId)
      .order("installed_at", { ascending: false });
    if (error) {
      throw dbError("listInstalled", error);
    }
    const rows = (data ?? []) as unknown as InstallRow[];
    const result: InstalledAgent[] = [];
    for (const row of rows) {
      const catalog = await this.loadCatalog(row.agent_key);
      if (catalog !== null) {
        result.push(await this.composeInstalled(row, catalog));
      }
    }
    return result;
  }

  async getInstalled(
    userId: string,
    key: string,
  ): Promise<InstalledAgent | null> {
    const row = await this.loadInstall(userId, key);
    if (row === null) {
      return null;
    }
    const catalog = await this.loadCatalog(key);
    return catalog === null ? null : this.composeInstalled(row, catalog);
  }

  async install(
    userId: string,
    key: string,
    customInstructions: string | null,
  ): Promise<InstallOutcome> {
    const catalog = await this.getCatalog(key);
    if (catalog === null) {
      return { kind: "not_found" };
    }
    const existing = await this.loadInstall(userId, key);
    if (existing !== null) {
      return { kind: "already_installed" };
    }
    const { data, error } = await this.client
      .from("user_installed_agents")
      .insert({
        user_id: userId,
        agent_key: key,
        enabled: true,
        custom_instructions: customInstructions,
        installed_version: catalog.version,
      })
      .select(INSTALL_COLUMNS)
      .maybeSingle();
    if (error) {
      if (error.code === "23505") {
        return { kind: "already_installed" };
      }
      throw dbError("install", error);
    }
    if (data === null) {
      throw new Error("install failed: no row returned");
    }
    const fullCatalog = await this.loadCatalog(key);
    if (fullCatalog === null) {
      return { kind: "not_found" };
    }
    return {
      kind: "created",
      row: await this.composeInstalled(data as unknown as InstallRow, fullCatalog),
    };
  }

  async updateInstall(
    userId: string,
    key: string,
    patch: InstallPatch,
  ): Promise<InstalledAgent | null> {
    const payload: Record<string, unknown> = {};
    if (patch.enabled !== undefined) {
      payload.enabled = patch.enabled;
    }
    if (patch.custom_instructions !== undefined) {
      payload.custom_instructions = patch.custom_instructions;
    }
    const { data, error } = await this.client
      .from("user_installed_agents")
      .update(payload)
      .eq("user_id", userId)
      .eq("agent_key", key)
      .select(INSTALL_COLUMNS)
      .maybeSingle();
    if (error) {
      throw dbError("updateInstall", error);
    }
    if (data === null) {
      return null;
    }
    const catalog = await this.loadCatalog(key);
    return catalog === null
      ? null
      : this.composeInstalled(data as unknown as InstallRow, catalog);
  }

  async removeInstall(userId: string, key: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("user_installed_agents")
      .delete()
      .eq("user_id", userId)
      .eq("agent_key", key)
      .select(INSTALL_COLUMNS);
    if (error) {
      throw dbError("removeInstall", error);
    }
    return Array.isArray(data) && data.length > 0;
  }

  async listEligible(userId: string): Promise<EligibleMarketplaceAgent[]> {
    const { data, error } = await this.client
      .from("user_installed_agents")
      .select(INSTALL_COLUMNS)
      .eq("user_id", userId)
      .eq("enabled", true);
    if (error) {
      throw dbError("listEligible", error);
    }
    const rows = (data ?? []) as unknown as InstallRow[];
    const result: EligibleMarketplaceAgent[] = [];
    for (const row of rows) {
      const catalog = await this.loadCatalog(row.agent_key);
      if (
        catalog === null ||
        !catalog.is_active ||
        row.installed_version !== catalog.version
      ) {
        continue;
      }
      const allowedTools = teamTools(catalog.allowed_tools);
      if (allowedTools.length === 0) {
        continue;
      }
      result.push({
        key: catalog.key,
        name: catalog.name,
        category: categoryOf(catalog.category),
        description: catalog.description,
        responsibilities: stringArray(catalog.responsibilities),
        instructions: catalog.instructions,
        customInstructions: row.custom_instructions,
        allowedTools,
      });
    }
    return result;
  }
}
