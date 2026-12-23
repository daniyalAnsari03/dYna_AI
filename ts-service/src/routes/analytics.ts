import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type {
  AnalyticsRepository,
  FeedbackRow,
  SuggestionRow,
  SuggestionStatus,
} from "../db/analyticsRepository.js";
import { analyze, buildEvidence } from "../analytics/metrics.js";

const DAY_MS = 86_400_000;
const MAX_WINDOW_DAYS = 366;

const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)));

const rangeSchema = z
  .object({ from: daySchema.optional(), to: daySchema.optional() })
  .refine((value) => {
    if (value.from === undefined || value.to === undefined) return true;
    if (value.from > value.to) return false;
    const span = Date.parse(`${value.to}T00:00:00.000Z`) -
      Date.parse(`${value.from}T00:00:00.000Z`);
    return span <= (MAX_WINDOW_DAYS - 1) * DAY_MS;
  });

const nameSchema = z.string().trim().min(1).max(100);
const idSchema = z.string().trim().min(1).max(100);
const statusSchema = z.enum(["open", "approved", "dismissed"]);
const ratingSchema = z.enum(["up", "down"]);

const feedbackBodySchema = z
  .object({
    task_id: idSchema,
    agent_name: nameSchema.nullable().optional(),
    rating: ratingSchema,
    comment: z.string().max(300).nullable().optional(),
  })
  .strict();

const feedbackQuerySchema = z
  .object({ task_id: idSchema, agent_name: nameSchema.optional() })
  .strict();

const suggestionQuerySchema = z
  .object({
    status: statusSchema.optional(),
    from: daySchema.optional(),
    to: daySchema.optional(),
  })
  .strict();

type Window = { from: string; to: string; fromIso: string; toIso: string };

function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function addDays(day: string, delta: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + delta * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

function resolveWindow(value: { from?: string; to?: string }): Window {
  const to = value.to ?? utcDay();
  const from = value.from ?? addDays(to, -29);
  return {
    from,
    to,
    fromIso: `${from}T00:00:00.000Z`,
    toIso: `${to}T23:59:59.999Z`,
  };
}

function unauthorized(reply: FastifyReply): null {
  reply.code(401).send({ error: "unauthorized" });
  return null;
}

function callerId(request: FastifyRequest, reply: FastifyReply): string | null {
  return request.user?.id ?? unauthorized(reply);
}

function invalid(reply: FastifyReply): null {
  reply.code(400).send({ error: "invalid_request" });
  return null;
}

function notFound(reply: FastifyReply): null {
  reply.code(404).send({ error: "not_found" });
  return null;
}

function visibleStatuses(rows: SuggestionRow[], status?: SuggestionStatus): SuggestionRow[] {
  return status === undefined
    ? rows
    : rows.filter((row) => row.status === status);
}

export type AnalyticsRouteOptions = {
  deps: AnalyticsRepository | (() => AnalyticsRepository);
};

export const analyticsRoutes: FastifyPluginAsync<AnalyticsRouteOptions> = async (
  app,
  options,
) => {
  const getRepo = (): AnalyticsRepository =>
    typeof options.deps === "function" ? options.deps() : options.deps;

  app.get("/analytics/agents", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const query = rangeSchema.safeParse(request.query);
    if (!query.success) return invalid(reply);
    const window = resolveWindow(query.data);
    try {
      const data = await getRepo().listWindowData(
        userId,
        window.fromIso,
        window.toIso,
      );
      return reply.send(analyze(data, window).agents);
    } catch (error) {
      app.log.error({ err: error }, "analytics agents failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.get("/analytics/agents/:agentName/evidence", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const query = rangeSchema.safeParse(request.query);
    if (!query.success) return invalid(reply);
    const params = z
      .object({ agentName: nameSchema })
      .safeParse(request.params);
    if (!params.success) return invalid(reply);
    const window = resolveWindow(query.data);
    try {
      const data = await getRepo().listWindowData(
        userId,
        window.fromIso,
        window.toIso,
      );
      return reply.send(buildEvidence(data, params.data.agentName));
    } catch (error) {
      app.log.error({ err: error }, "analytics evidence failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.get("/analytics/suggestions", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const query = suggestionQuerySchema.safeParse(request.query);
    if (!query.success) return invalid(reply);
    const window = resolveWindow(query.data);
    try {
      const repo = getRepo();
      const data = await repo.listWindowData(
        userId,
        window.fromIso,
        window.toIso,
      );
      for (const candidate of analyze(data, window).candidates) {
        await repo.insertSuggestion(userId, candidate);
      }
      const stored = await repo.listSuggestions(
        userId,
        window.fromIso,
        window.toIso,
      );
      return reply.send(visibleStatuses(stored, query.data.status));
    } catch (error) {
      app.log.error({ err: error }, "analytics suggestions failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  const decision = (
    next: "approved" | "dismissed",
    context: string,
  ): ((request: FastifyRequest, reply: FastifyReply) => Promise<void>) =>
    async (request, reply) => {
      const userId = callerId(request, reply);
      if (userId === null) return;
      const params = z.object({ id: idSchema }).safeParse(request.params);
      if (!params.success) {
        invalid(reply);
        return;
      }
      try {
        const row = await getRepo().decideSuggestion(
          userId,
          params.data.id,
          next,
        );
        if (row === null) {
          notFound(reply);
          return;
        }
        reply.send(row);
      } catch (error) {
        app.log.error({ err: error }, `${context} failed`);
        reply.code(500).send({ error: "internal_error" });
      }
    };

  app.post(
    "/analytics/suggestions/:id/approve",
    decision("approved", "analytics approve suggestion"),
  );
  app.post(
    "/analytics/suggestions/:id/dismiss",
    decision("dismissed", "analytics dismiss suggestion"),
  );

  app.post("/analytics/feedback", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const body = feedbackBodySchema.safeParse(request.body);
    if (!body.success) return invalid(reply);
    const input = {
      task_id: body.data.task_id,
      agent_name: body.data.agent_name ?? null,
      rating: body.data.rating,
      comment: body.data.comment ?? null,
    };
    try {
      const repo = getRepo();
      if (!(await repo.hasTask(userId, input.task_id))) return notFound(reply);
      if (await app.chatAccess.refuseTask(request, reply, input.task_id)) return;
      const existing = await repo.findFeedback(
        userId,
        input.task_id,
        input.agent_name,
      );
      const row: FeedbackRow =
        existing === null
          ? await repo.insertFeedback(userId, input)
          : await repo.updateFeedback(userId, existing.id, input);
      return reply.send(row);
    } catch (error) {
      app.log.error({ err: error }, "analytics feedback save failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.get("/analytics/feedback", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const query = feedbackQuerySchema.safeParse(request.query);
    if (!query.success) return invalid(reply);
    if (!(await getRepo().hasTask(userId, query.data.task_id))) {
      return reply.send([]);
    }
    if (await app.chatAccess.refuseTask(request, reply, query.data.task_id)) return;
    try {
      const rows = await getRepo().listFeedback(
        userId,
        query.data.task_id,
        query.data.agent_name ?? null,
      );
      return reply.send(rows);
    } catch (error) {
      app.log.error({ err: error }, "analytics feedback list failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });
};
