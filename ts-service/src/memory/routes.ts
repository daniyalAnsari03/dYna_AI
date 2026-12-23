import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { z } from "zod";
import {
  ActiveMemoryLimitError,
  MEMORY_APPLIES_WHEN,
  MEMORY_CATEGORIES,
  type MemoryRepository,
  type MemoryRow,
  type MemorySettingsRow,
} from "./repository.js";
import { checkSensitiveText } from "./sensitive.js";

const INVALID_REQUEST_DETAIL = "Check the request fields and try again.";
const LIMIT_REACHED_DETAIL = "You can keep at most 200 active memories.";

const memoryIdParamsSchema = z.object({ id: z.string().min(1) });

const memoryBodySchema = z.object({
  content: z.string().trim().min(1).max(500),
  category: z.enum(MEMORY_CATEGORIES),
  applies_when: z.enum(MEMORY_APPLIES_WHEN).optional(),
});

const categoryQuerySchema = z.object({
  category: z.enum(MEMORY_CATEGORIES),
});

const settingsBodySchema = z.object({
  enabled: z.boolean(),
  allowed_categories: z.array(z.enum(MEMORY_CATEGORIES)),
});

export type MemoryDeps = {
  repo: MemoryRepository;
};

export type MemoryRouteOptions = {
  deps: MemoryDeps | (() => MemoryDeps);
};

function resolveDeps(options: MemoryRouteOptions): MemoryDeps {
  return typeof options.deps === "function" ? options.deps() : options.deps;
}

function badRequest(reply: FastifyReply, detail = INVALID_REQUEST_DETAIL): void {
  void reply.code(400).send({ error: "invalid_request", detail });
}

function notFound(reply: FastifyReply): void {
  void reply.code(404).send({ error: "not_found" });
}

function limitReached(reply: FastifyReply): void {
  void reply
    .code(409)
    .send({ error: "memory_limit_reached", detail: LIMIT_REACHED_DETAIL });
}

function memoryResponse(memory: MemoryRow): MemoryRow {
  return {
    id: memory.id,
    user_id: memory.user_id,
    scope: memory.scope,
    category: memory.category,
    applies_when: memory.applies_when ?? "always",
    content: memory.content,
    status: memory.status,
    source: memory.source,
    source_task_id: memory.source_task_id,
    created_at: memory.created_at,
    updated_at: memory.updated_at,
  };
}

/**
 * User memory routes (Part B). All of them use the existing JWT hook and
 * resolve the owner from `request.user`; a missing id or a wrong owner is
 * always 404. No response includes the generated `search` column.
 */
export const memoryRoutes: FastifyPluginAsync<MemoryRouteOptions> = async (
  app,
  options,
) => {
  const getDeps = () => resolveDeps(options);

  app.get(
    "/memories",
    async (request, reply): Promise<MemoryRow[] | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const memories = await getDeps().repo.listMemories(request.user.id);
      return memories.map(memoryResponse);
    },
  );

  app.post(
    "/memories",
    async (request, reply): Promise<MemoryRow | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const body = memoryBodySchema.safeParse(request.body);
      if (!body.success) {
        badRequest(reply);
        return undefined;
      }
      const check = checkSensitiveText(body.data.content);
      if (!check.ok) {
        badRequest(reply, check.reason);
        return undefined;
      }
      try {
        const memory = await getDeps().repo.createMemory({
          user_id: request.user.id,
          content: body.data.content,
          category: body.data.category,
          applies_when: body.data.applies_when ?? "always",
          status: "active",
          source: "manual",
        });
        void reply.code(201).send(memoryResponse(memory));
        return undefined;
      } catch (reason) {
        if (reason instanceof ActiveMemoryLimitError) {
          limitReached(reply);
          return undefined;
        }
        throw reason;
      }
    },
  );

  app.patch(
    "/memories/:id",
    async (request, reply): Promise<MemoryRow | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const params = memoryIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        notFound(reply);
        return undefined;
      }
      const body = memoryBodySchema.safeParse(request.body);
      if (!body.success) {
        badRequest(reply);
        return undefined;
      }
      const check = checkSensitiveText(body.data.content);
      if (!check.ok) {
        badRequest(reply, check.reason);
        return undefined;
      }
      const memory = await getDeps().repo.updateMemory(
        params.data.id,
        request.user.id,
        {
          content: body.data.content,
          category: body.data.category,
          applies_when: body.data.applies_when,
        },
      );
      if (memory === null) {
        notFound(reply);
        return undefined;
      }
      return memoryResponse(memory);
    },
  );

  app.delete(
    "/memories/:id",
    async (request, reply): Promise<{ id: string } | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const params = memoryIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        notFound(reply);
        return undefined;
      }
      const deleted = await getDeps().repo.deleteMemory(
        params.data.id,
        request.user.id,
      );
      if (!deleted) {
        notFound(reply);
        return undefined;
      }
      return { id: params.data.id };
    },
  );

  app.delete(
    "/memories",
    async (
      request,
      reply,
    ): Promise<{ category: string; deleted: number } | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const query = categoryQuerySchema.safeParse(request.query);
      if (!query.success) {
        badRequest(reply);
        return undefined;
      }
      const deleted = await getDeps().repo.deleteByCategory(
        request.user.id,
        query.data.category,
      );
      return { category: query.data.category, deleted };
    },
  );

  app.post(
    "/memories/:id/approve",
    async (request, reply): Promise<MemoryRow | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const params = memoryIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        notFound(reply);
        return undefined;
      }
      try {
        const memory = await getDeps().repo.approveMemory(
          params.data.id,
          request.user.id,
        );
        if (memory === null) {
          notFound(reply);
          return undefined;
        }
        return memoryResponse(memory);
      } catch (reason) {
        if (reason instanceof ActiveMemoryLimitError) {
          limitReached(reply);
          return undefined;
        }
        throw reason;
      }
    },
  );

  app.post(
    "/memories/:id/reject",
    async (request, reply): Promise<{ id: string } | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const params = memoryIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        notFound(reply);
        return undefined;
      }
      const rejected = await getDeps().repo.rejectMemory(
        params.data.id,
        request.user.id,
      );
      if (!rejected) {
        notFound(reply);
        return undefined;
      }
      return { id: params.data.id };
    },
  );

  app.get(
    "/memory/settings",
    async (request, reply): Promise<MemorySettingsRow | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      return getDeps().repo.getSettings(request.user.id);
    },
  );

  app.put(
    "/memory/settings",
    async (request, reply): Promise<MemorySettingsRow | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const body = settingsBodySchema.safeParse(request.body);
      if (!body.success) {
        badRequest(reply);
        return undefined;
      }
      return getDeps().repo.upsertSettings(request.user.id, {
        enabled: body.data.enabled,
        allowed_categories: [...body.data.allowed_categories],
      });
    },
  );
};
