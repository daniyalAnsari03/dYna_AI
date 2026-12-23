import type { FastifyPluginAsync, FastifyReply } from "fastify";
import type {
  CatalogDetail,
  CatalogSummary,
  InstalledAgent,
  MarketplaceRepository,
} from "../marketplace/repository.js";
import {
  catalogQuerySchema,
  installBodySchema,
  keyParamsSchema,
  normalizedCustomInstructions,
  updateInstallBodySchema,
} from "../marketplace/validation.js";
import { checkSensitiveText, MAX_MEMORY_CHARS } from "../memory/sensitive.js";

const CUSTOM_INSTRUCTIONS_SENSITIVE_DETAIL =
  "Custom instructions must not contain passwords, keys, tokens, card numbers or ID numbers.";
const SENSITIVE_CHECK_OVERLAP = 64;

export type MarketplaceDeps = {
  repo: MarketplaceRepository;
};

export type MarketplaceRouteOptions = {
  deps: MarketplaceDeps | (() => MarketplaceDeps);
  /** MARKETPLACE_ENABLED; false pauses every route except /marketplace/status. */
  enabled?: boolean;
};

export const MARKETPLACE_PAUSED_DETAIL = "Marketplace is paused";

function resolveDeps(options: MarketplaceRouteOptions): MarketplaceDeps {
  return typeof options.deps === "function" ? options.deps() : options.deps;
}

function unauthorized(reply: FastifyReply): void {
  void reply.code(401).send({ error: "unauthorized" });
}

function badRequest(reply: FastifyReply, detail?: string): void {
  void reply
    .code(400)
    .send(
      detail === undefined
        ? { error: "invalid_request" }
        : { error: "invalid_request", detail },
    );
}

function notFound(reply: FastifyReply): void {
  void reply.code(404).send({ error: "not_found" });
}

function sensitiveCustomInstructionsDetail(
  value: string | null | undefined,
): string | null {
  const text = value?.trim() ?? "";
  if (text.length === 0) {
    return null;
  }
  const step = MAX_MEMORY_CHARS - SENSITIVE_CHECK_OVERLAP;
  for (let start = 0; start < text.length; start += step) {
    const check = checkSensitiveText(text.slice(start, start + MAX_MEMORY_CHARS));
    if (!check.ok) {
      return CUSTOM_INSTRUCTIONS_SENSITIVE_DETAIL;
    }
  }
  return null;
}

function catalogResponse(row: CatalogSummary) {
  return {
    key: row.key,
    name: row.name,
    category: row.category,
    description: row.description,
    responsibilities: row.responsibilities,
    example_tasks: row.example_tasks,
    allowed_tools: row.allowed_tools,
    version: row.version,
  };
}

function detailResponse(row: CatalogDetail) {
  return { ...catalogResponse(row), instructions: row.instructions };
}

function installedResponse(row: InstalledAgent) {
  return {
    key: row.key,
    name: row.name,
    category: row.category,
    enabled: row.enabled,
    custom_instructions: row.custom_instructions,
    installed_version: row.installed_version,
    catalog_version: row.catalog_version,
    stale: row.stale,
    installed_at: row.installed_at,
  };
}

function readKey(request: { params: unknown }): string | null {
  const parsed = keyParamsSchema.safeParse(request.params);
  return parsed.success ? parsed.data.key : null;
}

export const marketplaceRoutes: FastifyPluginAsync<MarketplaceRouteOptions> = async (
  app,
  options,
) => {
  const getDeps = () => resolveDeps(options);
  const enabled = options.enabled !== false;

  // Runs after the app-wide auth preHandler. While paused, nothing can be
  // listed, installed, enabled or removed; data and code stay untouched.
  app.addHook("preHandler", async (request, reply) => {
    if (enabled || request.routeOptions.url === "/marketplace/status") return;
    return reply
      .code(503)
      .send({ error: "marketplace_paused", detail: MARKETPLACE_PAUSED_DETAIL });
  });

  app.get("/marketplace/status", async (request, reply) => {
    if (!request.user) {
      unauthorized(reply);
      return undefined;
    }
    return { enabled };
  });

  app.get("/marketplace/agents", async (request, reply) => {
    if (!request.user) {
      unauthorized(reply);
      return undefined;
    }
    const query = catalogQuerySchema.safeParse(request.query ?? {});
    if (!query.success) {
      badRequest(reply);
      return undefined;
    }
    const rows = await getDeps().repo.listCatalog(
      query.data.category,
      query.data.search,
    );
    return rows.map(catalogResponse);
  });

  app.get("/marketplace/agents/:key", async (request, reply) => {
    if (!request.user) {
      unauthorized(reply);
      return undefined;
    }
    const key = readKey(request);
    if (key === null) {
      notFound(reply);
      return undefined;
    }
    const row = await getDeps().repo.getCatalog(key);
    if (row === null) {
      notFound(reply);
      return undefined;
    }
    return detailResponse(row);
  });

  app.get("/marketplace/installed", async (request, reply) => {
    if (!request.user) {
      unauthorized(reply);
      return undefined;
    }
    const rows = await getDeps().repo.listInstalled(request.user.id);
    return rows.map(installedResponse);
  });

  app.post("/marketplace/installed", async (request, reply) => {
    if (!request.user) {
      unauthorized(reply);
      return undefined;
    }
    const body = installBodySchema.safeParse(request.body);
    if (!body.success) {
      badRequest(reply);
      return undefined;
    }
    const customInstructions = normalizedCustomInstructions(
      body.data.custom_instructions,
    );
    const sensitiveDetail = sensitiveCustomInstructionsDetail(customInstructions);
    if (sensitiveDetail !== null) {
      badRequest(reply, sensitiveDetail);
      return undefined;
    }
    const outcome = await getDeps().repo.install(
      request.user.id,
      body.data.key,
      customInstructions,
    );
    if (outcome.kind === "not_found") {
      notFound(reply);
      return undefined;
    }
    if (outcome.kind === "already_installed") {
      void reply.code(409).send({ error: "already_installed" });
      return undefined;
    }
    void reply.code(201).send(installedResponse(outcome.row));
    return undefined;
  });

  app.patch("/marketplace/installed/:key", async (request, reply) => {
    if (!request.user) {
      unauthorized(reply);
      return undefined;
    }
    const key = readKey(request);
    if (key === null) {
      notFound(reply);
      return undefined;
    }
    const body = updateInstallBodySchema.safeParse(request.body);
    if (!body.success) {
      badRequest(reply);
      return undefined;
    }
    const patch: { enabled?: boolean; custom_instructions?: string | null } = {};
    if (Object.hasOwn(body.data, "enabled") && body.data.enabled !== undefined) {
      patch.enabled = body.data.enabled;
    }
    if (Object.hasOwn(body.data, "custom_instructions")) {
      const customInstructions = normalizedCustomInstructions(
        body.data.custom_instructions,
      );
      const sensitiveDetail = sensitiveCustomInstructionsDetail(customInstructions);
      if (sensitiveDetail !== null) {
        badRequest(reply, sensitiveDetail);
        return undefined;
      }
      patch.custom_instructions = customInstructions;
    }
    const row = await getDeps().repo.updateInstall(request.user.id, key, patch);
    if (row === null) {
      notFound(reply);
      return undefined;
    }
    return installedResponse(row);
  });

  app.delete("/marketplace/installed/:key", async (request, reply) => {
    if (!request.user) {
      unauthorized(reply);
      return undefined;
    }
    const key = readKey(request);
    if (key === null) {
      notFound(reply);
      return undefined;
    }
    const removed = await getDeps().repo.removeInstall(request.user.id, key);
    if (!removed) {
      notFound(reply);
      return undefined;
    }
    return reply.code(204).send();
  });
};
