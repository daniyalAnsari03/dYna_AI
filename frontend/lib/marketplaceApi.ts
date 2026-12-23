import { request } from "./api";

export const MAX_CUSTOM_INSTRUCTIONS = 1000;

export type MarketplaceCategory =
  | "Business"
  | "Finance"
  | "Marketing"
  | "Sales"
  | "HR"
  | "Support"
  | "Development";

export type CatalogAgent = {
  key: string;
  name: string;
  category: MarketplaceCategory;
  description: string;
  responsibilities: string[];
  example_tasks: string[];
  allowed_tools: string[];
  version: number;
};

export type CatalogAgentDetail = CatalogAgent & {
  instructions: string;
};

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

export type CatalogQuery = {
  category?: MarketplaceCategory;
  search?: string;
};

function catalogPath(query: CatalogQuery): string {
  const params = new URLSearchParams();
  if (query.category) params.set("category", query.category);
  const search = query.search?.trim();
  if (search) params.set("search", search);
  const suffix = params.toString();
  return suffix ? `/marketplace/agents?${suffix}` : "/marketplace/agents";
}

export type MarketplaceStatus = { enabled: boolean };

/** Backend pause switch (MARKETPLACE_ENABLED); always answered, even when paused. */
export function getMarketplaceStatus(signal?: AbortSignal): Promise<MarketplaceStatus> {
  return request<MarketplaceStatus>("/marketplace/status", signal ? { signal } : undefined);
}

export function listMarketplaceAgents(
  query: CatalogQuery = {},
  signal?: AbortSignal,
): Promise<CatalogAgent[]> {
  return request<CatalogAgent[]>(catalogPath(query), signal ? { signal } : undefined);
}

export function getMarketplaceAgent(
  key: string,
  signal?: AbortSignal,
): Promise<CatalogAgentDetail> {
  return request<CatalogAgentDetail>(
    `/marketplace/agents/${encodeURIComponent(key)}`,
    signal ? { signal } : undefined,
  );
}

export function listInstalledAgents(signal?: AbortSignal): Promise<InstalledAgent[]> {
  return request<InstalledAgent[]>("/marketplace/installed", signal ? { signal } : undefined);
}

export function installMarketplaceAgent(
  key: string,
  customInstructions: string | null = null,
): Promise<InstalledAgent> {
  return request<InstalledAgent>("/marketplace/installed", {
    method: "POST",
    body: JSON.stringify({ key, custom_instructions: customInstructions }),
  });
}

export function updateMarketplaceInstall(
  key: string,
  patch: { enabled?: boolean; custom_instructions?: string | null },
): Promise<InstalledAgent> {
  return request<InstalledAgent>(
    `/marketplace/installed/${encodeURIComponent(key)}`,
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
  );
}

export function removeMarketplaceInstall(key: string): Promise<void> {
  return request<void>(`/marketplace/installed/${encodeURIComponent(key)}`, {
    method: "DELETE",
  });
}
