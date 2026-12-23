import { failedReviewReason, REVIEW_NOTE } from "@/lib/reviewState";
import { byWindow, callGroups, loadedDatabase, mcpLabel, stepLabel, toolSteps, type ToolStep } from "@/lib/toolSteps";
import type { ReviewState, TeamState, ToolCall } from "@/lib/types";

/**
 * What the chat shows for one run, for every kind of question: plain steps in
 * the order they happened. Names of agents and other internals never appear.
 */

export type RunGroup = { intro: string | null; steps: ToolStep[]; calls: ToolCall[] };
export type RunActivity = {
  /** The first line above the agent's words, for example "Loaded Web search". */
  top: { text: string; detail: string | null } | null;
  groups: RunGroup[];
};

/** Every step of this part is done; while the run goes on, the next part is being written. */
export function partFinished(group: RunGroup): boolean {
  return group.steps.length > 0 && !group.steps.some((step) => step.status === "running");
}

const TOOL_KINDS: Record<string, string> = {
  web_search: "Web search",
  image_search: "Web search",
  calculate: "Calculator",
  create_pdf: "Files",
  create_xlsx: "Files",
  create_md: "Files",
  send_email: "Email",
};

/** A skill is named by the work it does, not by the agent that uses it. */
const SKILL_LABELS: Record<string, string> = {
  researcher: "Research",
  market_research_analyst: "Market research",
  competitor_analyst: "Competitor analysis",
  business_strategist: "Business strategy",
  data_analyst: "Data analysis",
  writer: "Writing",
  reviewer: "Quality check",
  summarizer: "Summarizing",
  fact_checker: "Fact checking",
};

function unique(values: readonly (string | undefined)[]): string[] {
  return [...new Set(values.filter((value): value is string => value !== undefined))];
}

function note(id: string, text: string, status: ToolStep["status"], detail: string | null = null): ToolStep {
  return { id, note: text, detail, status, source: null, title: text, request: [], response: [], raw: null };
}

function time(value: string | null | undefined): number {
  const at = value ? Date.parse(value) : NaN;
  // A row that has no time yet is the newest one.
  return Number.isNaN(at) ? Number.MAX_SAFE_INTEGER : at;
}

function reviewStep(review: ReviewState): ToolStep | null {
  if (review.runningAttempt !== null) return note("review", "Checking the answer", "running");
  const last = review.attempts.reduce<ReviewState["attempts"][number] | null>(
    (latest, attempt) => (latest === null || attempt.attempt > latest.attempt ? attempt : latest),
    null,
  );
  if (last === null || last.status === null) return null;
  // A check that did not pass is always said, in plain words.
  return last.status === "failed"
    ? note("review", "Checked the answer.", "ok", failedReviewReason(review) || REVIEW_NOTE)
    : note("review", "Checked the answer", "ok");
}

function teamSteps(calls: readonly ToolCall[], team: TeamState, working: boolean, review: ToolStep | null): ToolStep[] {
  const started = team.subtasks.filter((row) => row.status !== "waiting");
  const rows = [
    ...started.map((row) => ({
      at: time(row.started_at),
      step: note(
        row.id,
        row.title,
        row.status === "done" ? "ok" : row.status === "working" ? "running" : "failed",
      ),
    })),
    ...toolSteps(calls).map((step) => ({
      at: time(calls.find((call) => call.id === step.id)?.created_at),
      step,
    })),
  ]
    .sort((left, right) => left.at - right.at)
    .map((row) => row.step);
  if (review !== null) return [...rows, review];
  if (!working) return rows;
  if (started.length === 0) return [...rows, note("plan", "Planning the work", "running")];
  const allDone = team.subtasks.every((row) => ["done", "failed", "skipped"].includes(row.status));
  return allDone ? [...rows, note("write", "Putting the answer together", "running")] : rows;
}

/** "Listing products and getting orders" when the first part used more than one tool. */
function connectorLabel(calls: readonly ToolCall[]): string | null {
  const labels = unique(calls.map((call) => mcpLabel(call) ?? undefined));
  if (labels.length < 2 || mcpLabel(calls[0]) === null) return mcpLabel(calls[0]);
  const second = labels[1].charAt(0).toLowerCase() + labels[1].slice(1);
  return labels.length === 2 ? `${labels[0]} and ${second}` : `${labels[0]}, ${second} and ${labels.length - 2} more`;
}

export function runActivity({
  calls: saved,
  team,
  subtasks,
  review,
  working,
}: {
  calls: readonly ToolCall[];
  team: TeamState["team"];
  subtasks: TeamState["subtasks"];
  review: ReviewState;
  working: boolean;
}): RunActivity {
  const calls = saved.filter((call) => !byWindow(call));
  const checked = reviewStep(review);

  if (team !== null || subtasks.length > 0) {
    const skills = unique((team?.members ?? []).map((member) => SKILL_LABELS[member.template]));
    return {
      top: { text: "Loaded skills", detail: skills.length > 0 ? skills.join(", ") : null },
      groups: [{ intro: null, steps: teamSteps(calls, { team, subtasks }, working, checked), calls: [...calls] }],
    };
  }

  const groups = callGroups(calls).map((group): RunGroup => ({ ...group, steps: toolSteps(group.calls) }));
  if (groups.length === 0) {
    return { top: null, groups: checked === null ? [] : [{ intro: null, steps: [checked], calls: [] }] };
  }
  if (checked !== null) groups[groups.length - 1].steps.push(checked);

  const ask = groups[0].calls.find((call) => call.tool_name === "ask_database");
  const label = ask === undefined ? connectorLabel(groups[0].calls) : stepLabel(ask);
  // The database is loaded once: only the first group may name it, and only
  // when the top line does not already do so.
  groups.forEach((group, index) => {
    if (index > 0 || label === null) group.steps = group.steps.filter((step) => step.note !== "Loaded");
  });
  if (label !== null) return { top: { text: label, detail: null }, groups };
  const database = loadedDatabase(calls);
  if (database !== null) return { top: { text: "Loaded", detail: database }, groups };
  const kinds = unique(groups[0].calls.map((call) => TOOL_KINDS[call.tool_name]));
  return {
    top: kinds.length > 0 ? { text: "Loaded", detail: kinds.join(", ") } : { text: "Loaded tools", detail: null },
    groups,
  };
}
