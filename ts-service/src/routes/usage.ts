import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { UsageRepository } from "../db/usageRepository.js";
import { CHAT_NAME_USAGE } from "../agents/chatName.js";
import { estimateEvents, estimateGroup } from "../usage/cost.js";

/**
 * Cost Manager routes. Additive and personal: every query is scoped to the
 * authenticated user, and every cost is an estimate from tokens × prices.
 */

const DAY_MS = 86_400_000;

const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)));

const rangeSchema = z
  .object({ from: daySchema.optional(), to: daySchema.optional() })
  .refine((value) => value.from === undefined || value.to === undefined ||
    value.from <= value.to);

const limitSchema = z.coerce.number().int().min(1).max(100).default(20);
const daysSchema = z.coerce.number().int().min(1).max(366).default(30);
const moneySchema = z.number().finite().min(0).max(1_000_000_000);

const pricingBodySchema = z
  .object({
    model: z.string().trim().min(1).max(100),
    input_per_million: moneySchema,
    output_per_million: moneySchema,
  })
  .strict();

const pricingParamsSchema = z.object({ model: z.string().trim().min(1).max(100) });

const budgetBodySchema = z
  .object({
    daily_limit: moneySchema.nullable().optional(),
    monthly_limit: moneySchema.nullable().optional(),
    alerts_enabled: z.boolean().optional(),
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

function shortGoal(goal: string): string {
  const value = goal.trim();
  return value.length <= 100 ? value : `${value.slice(0, 100)}...`;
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

type AlertPeriod = "daily" | "monthly";
type AlertLevel = "ok" | "warning" | "exceeded" | "unknown";

function alertFor(
  period: AlertPeriod,
  limit: number | null,
  spentEstimated: number | null,
): {
  period: AlertPeriod;
  limit: number | null;
  spent_estimated: number | null;
  percent: number | null;
  level: AlertLevel;
  reason?: string;
  cost_basis: "estimated";
} {
  if (spentEstimated === null) {
    return {
      period,
      limit,
      spent_estimated: null,
      percent: null,
      level: "unknown",
      reason: "Estimated cost is unavailable because a model has no price set.",
      cost_basis: "estimated",
    };
  }
  const percent =
    limit === null || limit === 0
      ? null
      : Math.round((spentEstimated / limit) * 1000) / 10;
  const level: AlertLevel =
    limit === null || limit === 0
      ? "ok"
      : percent !== null && percent >= 100
        ? "exceeded"
        : percent !== null && percent >= 80
          ? "warning"
          : "ok";
  return {
    period,
    limit,
    spent_estimated: spentEstimated,
    percent,
    level,
    cost_basis: "estimated",
  };
}

export type UsageRouteOptions = {
  deps: UsageRepository | (() => UsageRepository);
};

export const usageRoutes: FastifyPluginAsync<UsageRouteOptions> = async (
  app,
  options,
) => {
  const getRepo = (): UsageRepository =>
    typeof options.deps === "function" ? options.deps() : options.deps;

  app.get("/usage/summary", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const query = rangeSchema.safeParse(request.query);
    if (!query.success) return invalid(reply);
    const window = resolveWindow(query.data);
    try {
      const [events, pricing] = await Promise.all([
        getRepo().listEvents(userId, window.fromIso, window.toIso),
        getRepo().listPricing(userId),
      ]);
      const totals = estimateEvents(events, pricing);
      return reply.send({
        from: window.from,
        to: window.to,
        currency: "USD",
        ...totals,
      });
    } catch (error) {
      app.log.error({ err: error }, "usage summary failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.get("/usage/by-agent", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const query = rangeSchema.safeParse(request.query);
    if (!query.success) return invalid(reply);
    const window = resolveWindow(query.data);
    try {
      const [events, pricing] = await Promise.all([
        getRepo().listEvents(userId, window.fromIso, window.toIso),
        getRepo().listPricing(userId),
      ]);
      const groups = new Map<string, typeof events>();
      for (const event of events) {
        const current = groups.get(event.agent_name) ?? [];
        current.push(event);
        groups.set(event.agent_name, current);
      }
      const rows = [...groups].map(([agentName, group]) => {
        const cost = estimateGroup(group, pricing);
        return {
          agent_name: agentName,
          input_tokens: cost.input_tokens,
          output_tokens: cost.output_tokens,
          total_tokens: cost.total_tokens,
          calls: cost.model_calls,
          estimated_cost: cost.estimated_cost,
          price_not_set: cost.price_not_set,
          cost_basis: cost.cost_basis,
        };
      });
      rows.sort(
        (a, b) =>
          (b.estimated_cost ?? -1) - (a.estimated_cost ?? -1) ||
          b.total_tokens - a.total_tokens ||
          a.agent_name.localeCompare(b.agent_name),
      );
      return reply.send(rows);
    } catch (error) {
      app.log.error({ err: error }, "usage by-agent failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.get("/usage/by-task", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const query = rangeSchema.safeParse(request.query);
    if (!query.success) return invalid(reply);
    const parsedLimit = limitSchema.safeParse(
      (request.query as { limit?: unknown }).limit ?? 20,
    );
    if (!parsedLimit.success) return invalid(reply);
    const window = resolveWindow(query.data);
    try {
      const [events, pricing] = await Promise.all([
        getRepo().listEvents(userId, window.fromIso, window.toIso),
        getRepo().listPricing(userId),
      ]);
      const groups = new Map<string, typeof events>();
      for (const event of events) {
        // naming a chat is not part of the run, so its numbers stay as they were
        if (event.agent_name === CHAT_NAME_USAGE) continue;
        const current = groups.get(event.task_id) ?? [];
        current.push(event);
        groups.set(event.task_id, current);
      }
      const tasks = await getRepo().listTaskGoals(userId, [...groups.keys()]);
      const isClosed = await app.chatAccess.isClosedTask(request);
      const taskById = new Map(tasks.map((task) => [task.id, task]));
      const rows = [...groups].map(([taskId, group]) => {
        const cost = estimateGroup(group, pricing);
        const task = taskById.get(taskId);
        return {
          task_id: taskId,
          goal: isClosed(taskId) ? "Locked chat" : shortGoal(task?.goal ?? ""),
          input_tokens: cost.input_tokens,
          output_tokens: cost.output_tokens,
          total_tokens: cost.total_tokens,
          calls: cost.model_calls,
          estimated_cost: cost.estimated_cost,
          price_not_set: cost.price_not_set,
          cost_basis: cost.cost_basis,
          created_at: task?.created_at ?? group[0]?.created_at ?? window.fromIso,
        };
      });
      rows.sort(
        (a, b) =>
          (b.estimated_cost ?? -1) - (a.estimated_cost ?? -1) ||
          b.total_tokens - a.total_tokens,
      );
      return reply.send(rows.slice(0, parsedLimit.data));
    } catch (error) {
      app.log.error({ err: error }, "usage by-task failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.get("/usage/daily", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const parsedDays = daysSchema.safeParse(
      (request.query as { days?: unknown }).days ?? 30,
    );
    if (!parsedDays.success) return invalid(reply);
    const days = parsedDays.data;
    const today = utcDay();
    const window = resolveWindow({ from: addDays(today, -(days - 1)), to: today });
    try {
      const [events, pricing] = await Promise.all([
        getRepo().listEvents(userId, window.fromIso, window.toIso),
        getRepo().listPricing(userId),
      ]);
      const byDay = new Map<string, typeof events>();
      for (let index = 0; index < days; index += 1) {
        byDay.set(addDays(today, index - (days - 1)), []);
      }
      for (const event of events) {
        const day = event.created_at.slice(0, 10);
        const current = byDay.get(day);
        if (current !== undefined) {
          current.push(event);
        }
      }
      const rows = [...byDay].map(([day, group]) => {
        const cost = estimateGroup(group, pricing);
        return {
          day,
          input_tokens: cost.input_tokens,
          output_tokens: cost.output_tokens,
          total_tokens: cost.total_tokens,
          estimated_cost: cost.estimated_cost,
          price_not_set: cost.price_not_set,
          cost_basis: cost.cost_basis,
        };
      });
      return reply.send(rows);
    } catch (error) {
      app.log.error({ err: error }, "usage daily failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.get("/usage/pricing", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    try {
      const repo = getRepo();
      const [prices, unpricedModels] = await Promise.all([
        repo.listPricing(userId),
        repo.listUnpricedModels(userId),
      ]);
      return reply.send({ prices, unpriced_models: unpricedModels });
    } catch (error) {
      app.log.error({ err: error }, "usage pricing failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.put("/usage/pricing", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const body = pricingBodySchema.safeParse(request.body);
    if (!body.success) return invalid(reply);
    try {
      const row = await getRepo().upsertPricing(userId, body.data);
      return reply.send(row);
    } catch (error) {
      app.log.error({ err: error }, "usage pricing update failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.delete("/usage/pricing/:model", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const params = pricingParamsSchema.safeParse(request.params);
    if (!params.success) return invalid(reply);
    try {
      const deleted = await getRepo().deletePricing(userId, params.data.model);
      if (!deleted) return notFound(reply);
      return reply.code(204).send();
    } catch (error) {
      app.log.error({ err: error }, "usage pricing delete failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.get("/usage/budget", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    try {
      const budget = await getRepo().getBudget(userId);
      return reply.send(
        budget ?? {
          daily_limit: null,
          monthly_limit: null,
          currency: "USD",
          alerts_enabled: true,
          updated_at: null,
        },
      );
    } catch (error) {
      app.log.error({ err: error }, "usage budget failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.put("/usage/budget", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const body = budgetBodySchema.safeParse(request.body);
    if (!body.success) return invalid(reply);
    try {
      const repo = getRepo();
      const existing = await repo.getBudget(userId);
      const provided = (key: string): boolean =>
        Object.prototype.hasOwnProperty.call(body.data, key);
      const row = await repo.upsertBudget(userId, {
        daily_limit: provided("daily_limit")
          ? body.data.daily_limit ?? null
          : existing?.daily_limit ?? null,
        monthly_limit: provided("monthly_limit")
          ? body.data.monthly_limit ?? null
          : existing?.monthly_limit ?? null,
        alerts_enabled: provided("alerts_enabled")
          ? body.data.alerts_enabled ?? true
          : existing?.alerts_enabled ?? true,
      });
      return reply.send(row);
    } catch (error) {
      app.log.error({ err: error }, "usage budget update failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.get("/usage/alerts", async (request, reply) => {
    const userId = callerId(request, reply);
    if (userId === null) return;
    const today = utcDay();
    const dailyWindow = resolveWindow({ from: today, to: today });
    const monthWindow = resolveWindow({
      from: `${today.slice(0, 7)}-01`,
      to: today,
    });
    try {
      const repo = getRepo();
      const [budget, dailyEvents, monthlyEvents, pricing] = await Promise.all([
        repo.getBudget(userId),
        repo.listEvents(userId, dailyWindow.fromIso, dailyWindow.toIso),
        repo.listEvents(userId, monthWindow.fromIso, monthWindow.toIso),
        repo.listPricing(userId),
      ]);
      const daily = estimateEvents(dailyEvents, pricing).estimated_cost;
      const monthly = estimateEvents(monthlyEvents, pricing).estimated_cost;
      return reply.send({
        currency: "USD",
        cost_basis: "estimated",
        alerts_enabled: budget?.alerts_enabled ?? true,
        items: [
          alertFor("daily", budget?.daily_limit ?? null, daily),
          alertFor("monthly", budget?.monthly_limit ?? null, monthly),
        ],
      });
    } catch (error) {
      app.log.error({ err: error }, "usage alerts failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });
};
