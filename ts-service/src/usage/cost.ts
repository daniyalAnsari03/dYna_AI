import type { ModelPricingRow, UsageEventRow } from "../db/usageRepository.js";

export type CostBasis = "estimated";

export type UsageSnapshot = {
  requests: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
};

export const ZERO_USAGE: Readonly<UsageSnapshot> = {
  requests: 0,
  input_tokens: 0,
  output_tokens: 0,
  total_tokens: 0,
};

export type TokenTotals = {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  model_calls: number;
  tool_calls: number;
  calls: number;
};

export type CostResult = {
  cost_basis: CostBasis;
  estimated_cost: number | null;
  priced_tokens: number;
  unpriced_tokens: number;
  price_not_set_models: string[];
  unavailable_events: number;
};

export type PricedRow = {
  model: string;
  input_per_million: number;
  output_per_million: number;
};

export type GroupCost = {
  cost_basis: CostBasis;
  estimated_cost: number | null;
  price_not_set: boolean;
};

const MILLION = 1_000_000;

/** The only place cost math happens: tokens × configured price per million. */
export function estimatedCostForTokens(
  inputTokens: number,
  outputTokens: number,
  price: PricedRow,
): number {
  return (
    (inputTokens / MILLION) * price.input_per_million +
    (outputTokens / MILLION) * price.output_per_million
  );
}

export function roundCost(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function buildPriceMap(
  pricing: readonly ModelPricingRow[],
): Map<string, PricedRow> {
  return new Map(
    pricing.map((row) => [
      row.model,
      {
        model: row.model,
        input_per_million: row.input_per_million,
        output_per_million: row.output_per_million,
      },
    ]),
  );
}

export function snapshotUsage(usage: {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}): UsageSnapshot {
  return {
    requests: usage.requests,
    input_tokens: usage.inputTokens,
    output_tokens: usage.outputTokens,
    total_tokens: usage.totalTokens,
  };
}

/** Resumed runs report cumulative usage; store only what this segment added. */
export function usageDelta(
  current: UsageSnapshot,
  baseline: UsageSnapshot,
): UsageSnapshot {
  return {
    requests: Math.max(0, current.requests - baseline.requests),
    input_tokens: Math.max(0, current.input_tokens - baseline.input_tokens),
    output_tokens: Math.max(0, current.output_tokens - baseline.output_tokens),
    total_tokens: Math.max(0, current.total_tokens - baseline.total_tokens),
  };
}

function rowTokens(event: UsageEventRow): number {
  if (event.total_tokens !== null) {
    return event.total_tokens;
  }
  return (event.input_tokens ?? 0) + (event.output_tokens ?? 0);
}

export function sumTokens(events: readonly UsageEventRow[]): TokenTotals {
  let input = 0;
  let output = 0;
  let total = 0;
  let modelCalls = 0;
  let toolCalls = 0;
  for (const event of events) {
    if (event.kind === "model") {
      modelCalls += 1;
    } else {
      toolCalls += 1;
    }
    if (event.source === "unavailable") {
      continue;
    }
    input += event.input_tokens ?? 0;
    output += event.output_tokens ?? 0;
    total += rowTokens(event);
  }
  return {
    input_tokens: input,
    output_tokens: output,
    total_tokens: total,
    model_calls: modelCalls,
    tool_calls: toolCalls,
    calls: modelCalls + toolCalls,
  };
}

export function estimateEvents(
  events: readonly UsageEventRow[],
  pricing: readonly ModelPricingRow[],
): TokenTotals & CostResult {
  const tokens = sumTokens(events);
  const prices = buildPriceMap(pricing);
  const unpricedModels = new Set<string>();
  let pricedTokens = 0;
  let unpricedTokens = 0;
  let unavailableEvents = 0;
  let cost = 0;
  for (const event of events) {
    if (event.source === "unavailable") {
      unavailableEvents += 1;
      continue;
    }
    if (event.kind !== "model") {
      continue;
    }
    const model = event.model ?? "unknown";
    const price = prices.get(model);
    const eventTokens = rowTokens(event);
    if (price === undefined) {
      unpricedModels.add(model);
      unpricedTokens += eventTokens;
      continue;
    }
    pricedTokens += eventTokens;
    cost += estimatedCostForTokens(
      event.input_tokens ?? 0,
      event.output_tokens ?? 0,
      price,
    );
  }
  return {
    ...tokens,
    cost_basis: "estimated",
    estimated_cost: unpricedModels.size === 0 ? roundCost(cost) : null,
    priced_tokens: pricedTokens,
    unpriced_tokens: unpricedTokens,
    price_not_set_models: [...unpricedModels].sort(),
    unavailable_events: unavailableEvents,
  };
}

export function estimateGroup(
  events: readonly UsageEventRow[],
  pricing: readonly ModelPricingRow[],
): TokenTotals & GroupCost {
  const priced = estimateEvents(events, pricing);
  return {
    input_tokens: priced.input_tokens,
    output_tokens: priced.output_tokens,
    total_tokens: priced.total_tokens,
    model_calls: priced.model_calls,
    tool_calls: priced.tool_calls,
    calls: priced.calls,
    cost_basis: "estimated",
    estimated_cost: priced.estimated_cost,
    price_not_set: priced.estimated_cost === null,
  };
}
