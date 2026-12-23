"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import PanelFrame, { EmptyRow, PanelError, Pills, Stat } from "@/components/shell/PanelFrame";
import { Chevron, Expand, LINE, LIST } from "@/components/shell/PanelRow";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import {
  approveAnalyticsSuggestion,
  dismissAnalyticsSuggestion,
  getAnalyticsAgents,
  getAnalyticsEvidence,
  getAnalyticsFeedback,
  getAnalyticsSuggestions,
  saveAnalyticsFeedback,
  type AgentMetricRow,
  type AnalyticsWindow,
  type FeedbackRating,
  type FeedbackRow,
  type SuggestionRow,
  type SuggestionStatus,
} from "@/lib/analyticsApi";
import { friendlyErrorMessage, isApiError } from "@/lib/api";
import { count, duration, lastDays, money, rangeDays, RANGES, type RangeKey } from "@/lib/panelFormat";
import EvidenceDialog from "./EvidenceDialog";

const TABS = [
  { id: "performance", label: "Agent performance" },
  { id: "suggestions", label: "Suggestions" },
  { id: "feedback", label: "Your feedback" },
] as const;

const RULES = [
  { id: "high_failure_rate", sample: "10 terminal executions" },
  { id: "slow_duration", sample: "10 finished executions per agent, 5 per peer, 3 peers" },
  { id: "retry_prone", sample: "10 subtasks" },
  { id: "tool_error_prone", sample: "20 tool calls" },
  { id: "review_failure_association", sample: "10 final reviews" },
  { id: "token_heavy", sample: "10 provider model events" },
] as const;

const STATUSES: readonly { value: SuggestionStatus; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "approved", label: "Approved" },
  { value: "dismissed", label: "Dismissed" },
];

type Choice = RangeKey | "custom";
const CHOICES: readonly { value: Choice; label: string }[] = [
  ...RANGES,
  { value: "custom", label: "Custom dates" },
];

type Pair = { task_id: string; agent_name: string | null };
type Draft = { rating: FeedbackRating | null; comment: string };

const MISSING = "Not available";
const NOTE = "text-[13px] leading-relaxed text-text-secondary";
const LABEL = "mb-[7px] block text-[13px] text-text-secondary";

function messageOf(reason: unknown): string {
  return isApiError(reason) ? reason.message : friendlyErrorMessage(reason);
}

function pairKey(pair: Pair): string {
  return `${pair.task_id}\u0000${pair.agent_name ?? ""}`;
}

function cell(value: number | null): string {
  return value === null ? MISSING : count(value);
}

function successRate(successes: number, failures: number): number | null {
  const all = successes + failures;
  return all === 0 ? null : successes / all;
}

function percent(value: number | null): string {
  return value === null ? MISSING : `${Math.round(value * 100)}%`;
}

/** Totals of the table below; nothing is estimated for a missing number. */
function totals(agents: readonly AgentMetricRow[]) {
  const sum = (pick: (row: AgentMetricRow) => number) => agents.reduce((all, row) => all + pick(row), 0);
  const timed = agents.filter((row) => row.avg_duration_ms !== null && row.sample_size > 0);
  const timedRuns = timed.reduce((all, row) => all + row.sample_size, 0);
  const priced = agents.filter((row) => row.estimated_cost !== null);
  return {
    runs: sum((row) => row.sample_size),
    success: successRate(sum((row) => row.successes), sum((row) => row.failures)),
    time:
      timedRuns === 0
        ? null
        : timed.reduce((all, row) => all + (row.avg_duration_ms ?? 0) * row.sample_size, 0) / timedRuns,
    cost: priced.length === 0 ? null : priced.reduce((all, row) => all + (row.estimated_cost ?? 0), 0),
  };
}

const HEAD = "flex h-10 items-center gap-4 text-[12px] text-text-secondary";
const NAME = "w-[150px] shrink-0 max-lg:w-auto max-lg:flex-1";
const BAR = "flex-1 max-lg:hidden";
const RATE = "w-[46px] shrink-0 text-right";
const RUNS = "w-[70px] shrink-0 text-right tabular-nums max-lg:hidden";
const WIDE = "w-[80px] shrink-0 text-right tabular-nums max-lg:hidden";
const STATS = "mb-3 grid grid-cols-4 gap-3 max-lg:grid-cols-2";

function TableHead() {
  return (
    <div className={HEAD}>
      <span className={NAME}>Agent</span>
      <span className={BAR}>Success rate</span>
      <span className={RATE} />
      <span className={RUNS}>Runs</span>
      <span className={WIDE}>Avg time</span>
      <span className={WIDE}>Est. cost</span>
      <span className="w-4 shrink-0" />
    </div>
  );
}

function AgentRow({
  row,
  open,
  onToggle,
  onEvidence,
}: {
  row: AgentMetricRow;
  open: boolean;
  onToggle: () => void;
  onEvidence: () => void;
}) {
  const rate = successRate(row.successes, row.failures);
  const details: [string, string][] = [
    ["Samples", cell(row.sample_size)],
    ["Success / fail", `${cell(row.successes)} / ${cell(row.failures)}`],
    ["Failure rate", row.failure_rate === null ? MISSING : `${(row.failure_rate * 100).toFixed(1)}%`],
    ["Avg ms", cell(row.avg_duration_ms)],
    ["Median ms", cell(row.median_duration_ms)],
    ["Retries", cell(row.retries)],
    ["Tool calls", cell(row.tool_calls)],
    ["Tool errors", cell(row.tool_errors)],
    ["Reviews", cell(row.reviews)],
    ["Review failures", cell(row.review_failures)],
    ["Tokens", cell(row.total_tokens)],
    ["Model calls", cell(row.model_calls)],
    ["Est. cost", row.estimated_cost === null ? MISSING : `$${row.estimated_cost.toFixed(4)} (estimated)`],
  ];
  return (
    <div className="border-t border-input-line">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="ui-focus flex h-[46px] w-full items-center gap-4 rounded-lg text-left text-[14px]"
      >
        <span className={`truncate font-semibold ${NAME}`}>{row.agent_name}</span>
        <span className={`block h-2 rounded bg-input-line ${BAR}`}>
          <span className="block h-2 rounded bg-bar" style={{ width: `${(rate ?? 0) * 100}%` }} />
        </span>
        <span className={RATE}>{rate === null ? "—" : percent(rate)}</span>
        <span className={RUNS}>{count(row.sample_size)}</span>
        <span className={WIDE}>{row.avg_duration_ms === null ? "—" : duration(row.avg_duration_ms)}</span>
        <span className={WIDE}>{row.estimated_cost === null ? "—" : money(row.estimated_cost)}</span>
        <Chevron open={open} />
      </button>
      <Expand open={open}>
        <div className="mb-4 rounded-[10px] bg-modal px-[18px] pb-3.5 pt-4 text-[13px]">
          <dl className="grid grid-cols-4 gap-x-6 gap-y-3 max-lg:grid-cols-2">
            {details.map(([label, value]) => (
              <div key={label}>
                <dt className="text-[12px] text-text-secondary">{label}</dt>
                <dd className="mt-1 tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {row.gaps.length > 0 && (
            <p className="mt-3 leading-relaxed text-text-secondary">
              <span className="text-text">Data notes: </span>
              {row.gaps.join(" ")}
            </p>
          )}
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-[12px] text-text-secondary">
              {row.metric_basis} · {row.attribution}
              {row.price_not_set ? " · price not set" : ""}
            </span>
            <button type="button" onClick={onEvidence} className="ui-ghost">
              View evidence
            </button>
          </div>
        </div>
      </Expand>
    </div>
  );
}

function LoadingBody({ performance }: { performance: boolean }) {
  return (
    <DelayedSkeleton>
      {performance && (
        <div className={STATS}>
          {["Total runs", "Success rate", "Avg time", "Estimated cost"].map((label) => (
            <Stat key={label} label={label} value={<Skeleton className="my-[3px] h-[21px] w-[70px]" />} />
          ))}
        </div>
      )}
      <div className={LIST}>
        {performance && <TableHead />}
        {Array.from({ length: performance ? 6 : 4 }, (_, row) => (
          <div
            key={row}
            className={`flex h-[47px] items-center gap-4 ${performance ? "border-t border-input-line" : LINE}`}
          >
            <span className={NAME}>
              <Skeleton className="h-3.5" style={{ width: 70 + ((row * 29) % 50) }} />
            </span>
            <Skeleton className="h-2 flex-1" />
            <Skeleton className="h-3.5 w-[60px]" />
          </div>
        ))}
      </div>
    </DelayedSkeleton>
  );
}

export default function AnalyticsPanel() {
  const [applied, setApplied] = useState<AnalyticsWindow>(() => lastDays(30));
  const [choice, setChoice] = useState<Choice>("30d");
  const [draftFrom, setDraftFrom] = useState(applied.from);
  const [draftTo, setDraftTo] = useState(applied.to);
  const [dateError, setDateError] = useState<string | null>(null);
  const [tab, setTab] = useState<string>("performance");
  const [agents, setAgents] = useState<AgentMetricRow[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<SuggestionStatus>("open");
  const [openAgent, setOpenAgent] = useState<string | null>(null);
  const [evidenceAgent, setEvidenceAgent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [feedbackRows, setFeedbackRows] = useState<FeedbackRow[]>([]);
  const [draftOverrides, setDraftOverrides] = useState<Record<string, Draft>>({});
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getAnalyticsAgents(applied, controller.signal),
      getAnalyticsSuggestions(applied, undefined, controller.signal),
    ])
      .then(([agentRows, suggestionRows]) => {
        setAgents(agentRows);
        setSuggestions(suggestionRows);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(messageOf(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [applied]);

  useEffect(() => {
    if (tab !== "feedback") return;
    const controller = new AbortController();
    const names = agents.slice(0, 10).map((row) => row.agent_name);
    Promise.all(names.map((name) => getAnalyticsEvidence(name, applied, controller.signal)))
      .then((lists) => {
        const seen = new Set<string>();
        const next: Pair[] = [];
        for (const row of lists.flat()) {
          const pair: Pair = { task_id: row.task_id, agent_name: row.agent_name };
          const key = pairKey(pair);
          if (seen.has(key)) continue;
          seen.add(key);
          next.push(pair);
        }
        const limited = next.slice(0, 20);
        setPairs(limited);
        const taskIds = [...new Set(limited.map((pair) => pair.task_id))];
        return Promise.all(
          taskIds.map((taskId) => getAnalyticsFeedback(taskId, undefined, controller.signal)),
        );
      })
      .then((groups) => setFeedbackRows(groups.flat()))
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setFeedbackNotice(messageOf(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setFeedbackLoading(false);
      });
    return () => controller.abort();
  }, [tab, agents, applied]);

  const drafts = useMemo(() => {
    const next: Record<string, Draft> = {};
    for (const pair of pairs) {
      const key = pairKey(pair);
      const saved = feedbackRows.find(
        (row) => row.task_id === pair.task_id && row.agent_name === pair.agent_name,
      );
      next[key] = draftOverrides[key] ?? {
        rating: saved?.rating ?? null,
        comment: saved?.comment ?? "",
      };
    }
    return next;
  }, [pairs, feedbackRows, draftOverrides]);

  const changeTab = (id: string): void => {
    if (id === tab) return;
    setTab(id);
    if (id === "feedback") {
      setFeedbackLoading(true);
      setFeedbackNotice(null);
    }
  };

  const applyWindow = (next: AnalyticsWindow): void => {
    setDateError(null);
    setLoading(true);
    setError(null);
    if (tab === "feedback") {
      setFeedbackLoading(true);
      setFeedbackNotice(null);
    }
    setApplied(next);
  };

  const choose = (next: Choice): void => {
    if (next === choice) return;
    setChoice(next);
    setDateError(null);
    if (next === "custom") {
      setDraftFrom(applied.from);
      setDraftTo(applied.to);
      return;
    }
    applyWindow(lastDays(rangeDays(next)));
  };

  const applyCustom = (): void => {
    if (draftFrom > draftTo) {
      setDateError("The start date must be on or before the end date.");
      return;
    }
    const span = Date.parse(`${draftTo}T00:00:00.000Z`) - Date.parse(`${draftFrom}T00:00:00.000Z`);
    if (span > 365 * 86_400_000) {
      setDateError("The window can cover at most 366 UTC days.");
      return;
    }
    applyWindow({ from: draftFrom, to: draftTo });
  };

  const refreshSuggestions = useCallback(async (): Promise<void> => {
    setSuggestions(await getAnalyticsSuggestions(applied));
  }, [applied]);

  const decide = async (row: SuggestionRow, action: "approve" | "dismiss"): Promise<void> => {
    setBusyId(row.id);
    setNotice(null);
    try {
      if (action === "approve") await approveAnalyticsSuggestion(row.id);
      else await dismissAnalyticsSuggestion(row.id);
      const nextStatus: SuggestionStatus = action === "approve" ? "approved" : "dismissed";
      setSuggestions((previous) =>
        previous.map((item) =>
          item.id === row.id
            ? { ...item, status: nextStatus, decided_at: new Date().toISOString() }
            : item,
        ),
      );
      setNotice("Decision recorded. No agent, instruction or SKILL.md was changed.");
    } catch (reason: unknown) {
      if (isApiError(reason) && reason.status === 404) {
        setNotice("That suggestion is no longer open. The list was refreshed.");
        try {
          await refreshSuggestions();
        } catch (refreshReason: unknown) {
          setNotice(messageOf(refreshReason));
        }
      } else {
        setNotice(messageOf(reason));
      }
    } finally {
      setBusyId(null);
    }
  };

  const saveFeedback = async (pair: Pair): Promise<void> => {
    const key = pairKey(pair);
    const draft = drafts[key];
    if (draft === undefined || draft.rating === null) {
      setFeedbackNotice("Choose up or down before saving.");
      return;
    }
    setBusyId(`feedback:${key}`);
    setFeedbackNotice(null);
    try {
      const saved = await saveAnalyticsFeedback({
        task_id: pair.task_id,
        agent_name: pair.agent_name,
        rating: draft.rating,
        comment: draft.comment.trim().length > 0 ? draft.comment.trim() : null,
      });
      setFeedbackRows((previous) => [...previous.filter((row) => row.id !== saved.id), saved]);
      setDraftOverrides((previous) => {
        const next = { ...previous };
        delete next[key];
        return next;
      });
      setFeedbackNotice("Feedback saved. It is an opinion and is never averaged into a metric.");
    } catch (reason: unknown) {
      setFeedbackNotice(messageOf(reason));
    } finally {
      setBusyId(null);
    }
  };

  const total = totals(agents);
  const visibleSuggestions = suggestions.filter((row) => row.status === statusFilter);
  const suggestedRules = new Set(suggestions.map((row) => row.rule_id));

  const performance = loading ? (
    <LoadingBody performance />
  ) : agents.length === 0 ? (
    error === null && (
      <EmptyRow>
        No agent activity was recorded in this UTC window. No score or estimate is invented.
      </EmptyRow>
    )
  ) : (
    <div className="ui-fade-in">
      <div className={STATS}>
        <Stat label="Total runs" value={count(total.runs)} />
        <Stat label="Success rate" value={percent(total.success)} />
        <Stat label="Avg time" value={total.time === null ? MISSING : duration(total.time)} />
        <Stat label="Estimated cost" value={total.cost === null ? MISSING : money(total.cost)} />
      </div>
      <div className={LIST}>
        <TableHead />
        {agents.map((row) => (
          <AgentRow
            key={row.agent_name}
            row={row}
            open={openAgent === row.agent_name}
            onToggle={() => setOpenAgent(openAgent === row.agent_name ? null : row.agent_name)}
            onEvidence={() => setEvidenceAgent(row.agent_name)}
          />
        ))}
      </div>
    </div>
  );

  const suggestionList = (
    <div className="flex flex-col gap-3">
      <p className={NOTE}>
        Suggestions are fixed rules over measured data. Approve only records your decision; it does not
        change any agent, instruction or SKILL.md.
      </p>
      <Pills label="Status" items={STATUSES} value={statusFilter} onChange={setStatusFilter} />
      {loading ? (
        <LoadingBody performance={false} />
      ) : visibleSuggestions.length === 0 ? (
        <EmptyRow>No {statusFilter} suggestions in this window.</EmptyRow>
      ) : (
        <div className={`${LIST} ui-fade-in`}>
          {visibleSuggestions.map((row) => (
            <article key={row.id} className={`py-4 ${LINE}`}>
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-text-secondary">
                <span className="ui-chip !px-[9px] !py-1 !text-[12px] text-text">{row.rule_id}</span>
                <span>{row.agent_name}</span>
                <span>· {row.status}</span>
              </div>
              <p className="mt-2 text-[14px] leading-relaxed">{row.message}</p>
              <p className="mt-2 text-[12px] leading-relaxed text-text-secondary">
                Evidence:{" "}
                {Object.entries(row.evidence.metrics)
                  .map(([key, value]) => `${key.replaceAll("_", " ")} ${value ?? MISSING}`)
                  .join(" · ")}
              </p>
              <p className="mt-1 text-[12px] text-text-secondary">
                Rule version {row.evidence.rule_version} · sources {row.evidence.sources.join(", ")}
              </p>
              {row.status === "open" && (
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={busyId === row.id}
                    onClick={() => void decide(row, "dismiss")}
                    className="ui-ghost"
                  >
                    Dismiss
                  </button>
                  <button
                    type="button"
                    disabled={busyId === row.id}
                    onClick={() => void decide(row, "approve")}
                    className="ui-btn"
                  >
                    Approve
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      <div className="ui-tile">
        <h3 className="text-[14px] font-semibold">Insufficient sample size</h3>
        <p className={`mt-1 ${NOTE}`}>
          A rule with too little data produces no suggestion, never a low-confidence one.
        </p>
        <ul className={`mt-2 ${NOTE}`}>
          {RULES.filter((rule) => !suggestedRules.has(rule.id)).map((rule) => (
            <li key={rule.id}>
              {rule.id}: requires {rule.sample}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );

  const feedback = (
    <div className="flex flex-col gap-3">
      <p className={NOTE}>
        Feedback is your opinion on a specific task and agent pair. It is stored separately and is never
        used to calculate a measured metric or trigger a rule.
      </p>
      {feedbackNotice !== null && (
        <p role="status" className="ui-tile text-[13px]">
          {feedbackNotice}
        </p>
      )}
      {feedbackLoading ? (
        <LoadingBody performance={false} />
      ) : pairs.length === 0 ? (
        <EmptyRow>
          No task and agent pairs with evidence exist in this window. Open a task from the performance
          table to review it first.
        </EmptyRow>
      ) : (
        <div className={`${LIST} ui-fade-in`}>
          {pairs.map((pair) => {
            const key = pairKey(pair);
            const draft = drafts[key] ?? { rating: null, comment: "" };
            const saved = feedbackRows.find(
              (row) => row.task_id === pair.task_id && row.agent_name === pair.agent_name,
            );
            const change = (next: Partial<Draft>) =>
              setDraftOverrides((previous) => ({ ...previous, [key]: { ...draft, ...next } }));
            return (
              <article key={key} className={`py-4 ${LINE}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold">{pair.agent_name ?? "Task-level output"}</p>
                    <p className="mt-1 text-[12px] text-text-secondary [overflow-wrap:anywhere]">
                      Task {pair.task_id} ·{" "}
                      {saved === undefined ? "No feedback saved yet" : `Saved: ${saved.rating}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Good output for ${pair.agent_name ?? "task"}`}
                    aria-pressed={draft.rating === "up"}
                    onClick={() => change({ rating: "up" })}
                    className={draft.rating === "up" ? "ui-btn" : "ui-ghost"}
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    aria-label={`Poor output for ${pair.agent_name ?? "task"}`}
                    aria-pressed={draft.rating === "down"}
                    onClick={() => change({ rating: "down" })}
                    className={draft.rating === "down" ? "ui-btn" : "ui-ghost"}
                  >
                    Down
                  </button>
                </div>
                <label className="mt-3 block">
                  <span className={LABEL}>Comment (optional)</span>
                  <textarea
                    value={draft.comment}
                    maxLength={300}
                    rows={2}
                    placeholder="What did you notice?"
                    onChange={(event) => change({ comment: event.target.value })}
                    className="ui-field block resize-y"
                  />
                </label>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[12px] text-text-secondary">{draft.comment.length}/300</span>
                  <button
                    type="button"
                    disabled={busyId === `feedback:${key}`}
                    onClick={() => void saveFeedback(pair)}
                    className="ui-btn"
                  >
                    Save feedback
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <>
      <PanelFrame
        title="Analytics & Agent Performance"
        subtitle="Measured execution data, rule-based suggestions and your own feedback are kept separate."
        tabs={TABS}
        active={tab}
        onTab={changeTab}
        busy={loading}
      >
        <Pills label="Date range" items={CHOICES} value={choice} onChange={choose} className="my-[18px] max-lg:mb-3.5 max-lg:mt-0" />
        {choice === "custom" && (
          <div className="mb-[18px] flex flex-wrap items-end gap-3">
            <label className="w-[170px]">
              <span className={LABEL}>From (UTC)</span>
              <input
                type="date"
                value={draftFrom}
                max={draftTo}
                onChange={(event) => setDraftFrom(event.target.value)}
                className="ui-field"
              />
            </label>
            <label className="w-[170px]">
              <span className={LABEL}>To (UTC)</span>
              <input
                type="date"
                value={draftTo}
                min={draftFrom}
                onChange={(event) => setDraftTo(event.target.value)}
                className="ui-field"
              />
            </label>
            <button type="button" onClick={applyCustom} className="ui-btn mb-[5px]">
              Apply window
            </button>
          </div>
        )}
        {dateError !== null && (
          <div className="mb-3">
            <PanelError message={dateError} />
          </div>
        )}
        {error !== null && (
          <div className="mb-3">
            <PanelError message={error} />
          </div>
        )}
        {notice !== null && tab !== "feedback" && (
          <p role="status" className="ui-tile mb-3 text-[13px]">
            {notice}
          </p>
        )}
        {tab === "performance" ? performance : tab === "suggestions" ? suggestionList : feedback}
      </PanelFrame>
      <EvidenceDialog agentName={evidenceAgent} window={applied} onClose={() => setEvidenceAgent(null)} />
    </>
  );
}
