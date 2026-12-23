"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import PanelFrame, { EmptyRow, PanelError, Pills, Stat } from "@/components/shell/PanelFrame";
import { LINE, LIST } from "@/components/shell/PanelRow";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import Switch from "@/components/ui/Switch";
import {
  deleteUsagePricing,
  friendlyErrorMessage,
  getUsageAlerts,
  getUsageBudget,
  getUsageByAgent,
  getUsageByTask,
  getUsageDaily,
  getUsagePricing,
  getUsageSummary,
  isApiError,
  putUsageBudget,
  putUsagePricing,
} from "@/lib/api";
import { count, lastDays, money, rangeDays, RANGES, type RangeKey } from "@/lib/panelFormat";
import type {
  ModelPrice,
  UsageAgentRow,
  UsageAlertsResponse,
  UsageBudget,
  UsageDailyRow,
  UsagePricingResponse,
  UsageSummary,
  UsageTaskRow,
} from "@/lib/types";
import { useIsPhone } from "@/lib/useIsPhone";
import DailyChart from "./DailyChart";
import PhoneCosts, { PhoneChartCard, PhoneStats } from "./PhoneCosts";

type Loaded = {
  summary: UsageSummary;
  agents: UsageAgentRow[];
  tasks: UsageTaskRow[];
  daily: UsageDailyRow[];
  pricing: UsagePricingResponse;
  budget: UsageBudget;
  alerts: UsageAlertsResponse;
};

type PanelState =
  | { kind: "loading" }
  | { kind: "ready"; data: Loaded }
  | { kind: "error"; message: string };

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "by-agent", label: "By agent" },
  { id: "by-task", label: "By task" },
  { id: "model-prices", label: "Model prices" },
  { id: "budget", label: "Budget" },
] as const;

const NO_USAGE = "No usage recorded yet. Run a task to see usage here.";
const FIELD_LABEL = "mb-[7px] block text-[13px] text-text-secondary";
const NOTE = "mt-3 text-[12px] leading-relaxed text-text-secondary max-lg:mb-3 max-lg:mt-0 max-lg:px-3";

function cost(value: number | null): string {
  return value === null ? "Price not set" : money(value);
}

function calls(value: number): string {
  return `${count(value)} ${value === 1 ? "call" : "calls"}`;
}

function errorMessage(reason: unknown): string {
  return isApiError(reason) ? reason.message : friendlyErrorMessage(reason);
}

function alertText(item: UsageAlertsResponse["items"][number]): string {
  const period = item.period === "daily" ? "Daily" : "Monthly";
  if (item.level === "unknown") {
    return item.reason ?? "Estimated cost is unavailable because a model has no price set.";
  }
  if (item.level === "exceeded") {
    return `${period} budget exceeded: ${cost(item.spent_estimated)} spent of ${cost(item.limit)} limit.`;
  }
  const used = item.percent === null ? "No limit" : `${item.percent}%`;
  return `${period} budget warning: ${used} of ${cost(item.limit)} limit used.`;
}

function Alerts({ alerts }: { alerts: UsageAlertsResponse["items"] }) {
  const visible = alerts.filter((item) => item.level !== "ok");
  if (visible.length === 0) return null;
  return (
    <div className="mb-3 flex flex-col gap-2" role="status">
      {visible.map((item) => (
        <p
          key={item.period}
          className={`rounded-xl px-4 py-3 text-[13px] leading-relaxed ${
            item.level === "exceeded" ? "bg-bad-bg text-bad" : "border border-input-line bg-tile"
          }`}
        >
          {alertText(item)}
        </p>
      ))}
    </div>
  );
}

const STATS = "grid grid-cols-4 gap-3 max-lg:grid-cols-2";

function ChartCard({ children }: { children: ReactNode }) {
  return (
    <div className="ui-tile mt-3">
      <div className="mb-3.5 flex items-center justify-between gap-3 text-[13px]">
        <span>Daily usage</span>
        <span className="text-text-secondary">Tokens per day</span>
      </div>
      {children}
    </div>
  );
}

function Overview({ data }: { data: Loaded }) {
  const { summary, daily } = data;
  const phone = useIsPhone();
  if (summary.total_tokens === 0 && summary.model_calls === 0 && summary.tool_calls === 0) {
    return <EmptyRow>{NO_USAGE}</EmptyRow>;
  }
  return (
    <>
      {phone ? (
        <PhoneCosts summary={summary} daily={daily} agents={data.agents} />
      ) : (
        <>
          <div className={STATS}>
            <Stat label="Total tokens" value={count(summary.total_tokens)} />
            <Stat label="Model calls" value={count(summary.model_calls)} />
            <Stat label="Tool calls" value={count(summary.tool_calls)} />
            <Stat label="Estimated cost" value={cost(summary.estimated_cost)} />
          </div>
          <ChartCard>
            <DailyChart daily={daily} />
          </ChartCard>
        </>
      )}
      {summary.estimated_cost === null && summary.price_not_set_models.length > 0 && (
        <p className={NOTE}>Models without a price: {summary.price_not_set_models.join(", ")}.</p>
      )}
      {summary.unavailable_events > 0 && (
        <p className={NOTE}>
          {calls(summary.unavailable_events)} had no usage data from the provider.
        </p>
      )}
    </>
  );
}

const HEAD = "flex h-10 items-center gap-4 text-[12px] text-text-secondary";
const ROW = `flex min-h-[46px] items-center gap-4 py-2 text-[14px] ${LINE}`;
const NUMBER = "shrink-0 text-right tabular-nums";

function ByAgent({ agents }: { agents: UsageAgentRow[] }) {
  if (agents.length === 0) return <EmptyRow>{NO_USAGE}</EmptyRow>;
  return (
    <div className={LIST}>
      <div className={HEAD}>
        <span className="flex-1">Agent</span>
        <span className={`w-[110px] max-lg:w-[72px] ${NUMBER}`}>Tokens</span>
        <span className={`w-[90px] max-lg:w-[44px] ${NUMBER}`}>Calls</span>
        <span className={`w-[110px] max-lg:w-[72px] ${NUMBER}`}>Cost</span>
      </div>
      <div className="border-t border-input-line">
        {agents.map((row) => (
          <div key={row.agent_name} className={ROW}>
            <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{row.agent_name}</span>
            <span className={`w-[110px] max-lg:w-[72px] ${NUMBER}`}>{count(row.total_tokens)}</span>
            <span className={`w-[90px] max-lg:w-[44px] ${NUMBER}`}>{count(row.calls)}</span>
            <span
              className={`w-[110px] max-lg:w-[72px] ${NUMBER} ${row.price_not_set ? "text-text-secondary" : ""}`}
            >
              {cost(row.estimated_cost)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ByTask({ tasks }: { tasks: UsageTaskRow[] }) {
  if (tasks.length === 0) return <EmptyRow>{NO_USAGE}</EmptyRow>;
  return (
    <div className={LIST}>
      <div className={HEAD}>
        <span className="flex-1">Task</span>
        <span className={`w-[110px] max-lg:w-[72px] ${NUMBER}`}>Tokens</span>
        <span className={`w-[110px] max-lg:w-[72px] ${NUMBER}`}>Cost</span>
        <span className={`w-[100px] max-lg:hidden ${NUMBER}`}>Date</span>
      </div>
      <div className="border-t border-input-line">
        {tasks.map((row) => (
          <div key={row.task_id} className={ROW}>
            <Link
              href={`/new?run=${encodeURIComponent(row.task_id)}`}
              className="ui-focus min-w-0 flex-1 truncate rounded-sm font-semibold underline-offset-2 hover:underline"
              title={row.goal}
            >
              {row.goal || "Untitled task"}
            </Link>
            <span className={`w-[110px] max-lg:w-[72px] ${NUMBER}`}>{count(row.total_tokens)}</span>
            <span
              className={`w-[110px] max-lg:w-[72px] ${NUMBER} ${row.price_not_set ? "text-text-secondary" : ""}`}
            >
              {cost(row.estimated_cost)}
            </span>
            <span className={`w-[100px] text-text-secondary max-lg:hidden ${NUMBER}`}>
              {new Date(row.created_at).toISOString().slice(0, 10)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Prices({ pricing, onChanged }: { pricing: UsagePricingResponse; onChanged: () => void }) {
  const [model, setModel] = useState("");
  const [inputPrice, setInputPrice] = useState("");
  const [outputPrice, setOutputPrice] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function fill(name: string, input: string, output: string, edited: string | null): void {
    setModel(name);
    setInputPrice(input);
    setOutputPrice(output);
    setEditing(edited);
    setError(null);
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const name = model.trim();
    const input = Number(inputPrice);
    const output = Number(outputPrice);
    if (
      name.length === 0 ||
      name.length > 100 ||
      inputPrice.trim().length === 0 ||
      outputPrice.trim().length === 0 ||
      !Number.isFinite(input) ||
      !Number.isFinite(output) ||
      input < 0 ||
      output < 0
    ) {
      setError("Enter a model name and non-negative prices per million tokens.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await putUsagePricing({ model: name, input_per_million: input, output_per_million: output });
      fill("", "", "", null);
      onChanged();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function remove(name: string): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await deleteUsagePricing(name);
      if (editing === name) fill("", "", "", null);
      onChanged();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  const edit = (price: ModelPrice) =>
    fill(price.model, String(price.input_per_million), String(price.output_per_million), price.model);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] leading-relaxed text-text-secondary">
        Take prices from your provider&apos;s pricing page. dYna does not set prices for you.
      </p>
      {pricing.prices.length === 0 ? (
        <EmptyRow>No prices set yet. Add one to see estimated costs.</EmptyRow>
      ) : (
        <div className={LIST}>
          {pricing.prices.map((price) => (
            <div key={price.model} className={`flex min-h-[62px] items-center gap-4 py-2 ${LINE}`}>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold [overflow-wrap:anywhere]">{price.model}</p>
                <p className="mt-1 text-[12px] text-text-secondary">
                  {`$${price.input_per_million} input / $${price.output_per_million} output per million tokens`}
                </p>
              </div>
              <PopMenu
                label={`Actions for ${price.model}`}
                disabled={busy}
                triggerClassName="ui-focus rounded-lg p-1.5 text-text-secondary transition-colors duration-150 hover:bg-sel hover:text-text data-[open=true]:bg-sel data-[open=true]:text-text"
                items={[
                  { label: "Edit", icon: <Icon name="pencil" size={16} />, onSelect: () => edit(price) },
                  {
                    label: "Delete",
                    icon: <Icon name="trash" size={16} />,
                    onSelect: () => void remove(price.model),
                  },
                ]}
              >
                <Icon name="dots" size={18} />
              </PopMenu>
            </div>
          ))}
        </div>
      )}
      {pricing.unpriced_models.length > 0 && (
        <div className="ui-tile">
          <p className="text-[13px] text-text-secondary">Models used without a price</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {pricing.unpriced_models.map((name) => (
              <button key={name} type="button" className="ui-ghost" onClick={() => fill(name, "", "", null)}>
                Add price: {name}
              </button>
            ))}
          </div>
        </div>
      )}
      <form onSubmit={(event) => void save(event)} noValidate className="ui-tile">
        <div className="grid grid-cols-3 gap-3 max-lg:grid-cols-1">
          <label>
            <span className={FIELD_LABEL}>Model</span>
            <input
              className="ui-field"
              value={model}
              maxLength={100}
              placeholder="Model name"
              onChange={(event) => setModel(event.target.value)}
            />
          </label>
          <label>
            <span className={FIELD_LABEL}>Input per million tokens</span>
            <input
              className="ui-field"
              type="number"
              min="0"
              step="any"
              value={inputPrice}
              onChange={(event) => setInputPrice(event.target.value)}
            />
          </label>
          <label>
            <span className={FIELD_LABEL}>Output per million tokens</span>
            <input
              className="ui-field"
              type="number"
              min="0"
              step="any"
              value={outputPrice}
              onChange={(event) => setOutputPrice(event.target.value)}
            />
          </label>
        </div>
        {error !== null && (
          <p role="alert" className="mt-3 text-[13px] text-bad">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          {editing !== null && (
            <button type="button" disabled={busy} className="ui-ghost" onClick={() => fill("", "", "", null)}>
              Cancel
            </button>
          )}
          <button type="submit" disabled={busy} className="ui-btn">
            {editing === null ? "Save" : "Save changes"}
          </button>
        </div>
      </form>
    </div>
  );
}

function Budget({ budget, onChanged }: { budget: UsageBudget; onChanged: () => void }) {
  const [dailyLimit, setDailyLimit] = useState(budget.daily_limit === null ? "" : String(budget.daily_limit));
  const [monthlyLimit, setMonthlyLimit] = useState(
    budget.monthly_limit === null ? "" : String(budget.monthly_limit),
  );
  const [alertsEnabled, setAlertsEnabled] = useState(budget.alerts_enabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const daily = dailyLimit.trim() === "" ? null : Number(dailyLimit);
    const monthly = monthlyLimit.trim() === "" ? null : Number(monthlyLimit);
    if (
      (daily !== null && (!Number.isFinite(daily) || daily < 0)) ||
      (monthly !== null && (!Number.isFinite(monthly) || monthly < 0))
    ) {
      setError("Limits must be non-negative numbers. Leave a limit empty for no limit.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await putUsageBudget({ daily_limit: daily, monthly_limit: monthly, alerts_enabled: alertsEnabled });
      onChanged();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} noValidate>
      <p className="mb-3 text-[13px] text-text-secondary">Budgets warn only. Tasks are never blocked.</p>
      <div className="ui-tile">
        <div className="grid grid-cols-2 gap-3 max-lg:grid-cols-1">
          <label>
            <span className={FIELD_LABEL}>Daily limit (USD)</span>
            <input
              className="ui-field"
              type="number"
              min="0"
              step="any"
              value={dailyLimit}
              placeholder="No limit"
              onChange={(event) => setDailyLimit(event.target.value)}
            />
          </label>
          <label>
            <span className={FIELD_LABEL}>Monthly limit (USD)</span>
            <input
              className="ui-field"
              type="number"
              min="0"
              step="any"
              value={monthlyLimit}
              placeholder="No limit"
              onChange={(event) => setMonthlyLimit(event.target.value)}
            />
          </label>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={alertsEnabled}
          disabled={busy}
          onClick={() => setAlertsEnabled((value) => !value)}
          className="ui-focus mt-4 flex w-full items-center justify-between gap-3 rounded-lg text-left text-[14px] font-semibold"
        >
          Alerts on
          <Switch on={alertsEnabled} size="md" />
        </button>
        {error !== null && (
          <p role="alert" className="mt-3 text-[13px] text-bad">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end">
          <button type="submit" disabled={busy} className="ui-btn">
            Save
          </button>
        </div>
      </div>
    </form>
  );
}

function LoadingBody({ tab }: { tab: string }) {
  const phone = useIsPhone();
  if (tab !== "overview") {
    return (
      <DelayedSkeleton>
        <div className={LIST}>
          {Array.from({ length: 6 }, (_, row) => (
            <div key={row} className={`flex h-[46px] items-center justify-between gap-4 ${LINE}`}>
              <Skeleton className="h-3.5" style={{ width: 90 + ((row * 41) % 90) }} />
              <Skeleton className="h-3.5 w-[70px]" />
            </div>
          ))}
        </div>
      </DelayedSkeleton>
    );
  }
  if (phone) {
    const value = <Skeleton className="my-[3px] h-[18px] w-[80px]" />;
    return (
      <DelayedSkeleton>
        <PhoneStats tokens={value} cost={value} modelCalls={value} toolCalls={value} />
        <PhoneChartCard>
          <Skeleton className="mb-2.5 aspect-[322/170] w-full !rounded-[10px]" />
        </PhoneChartCard>
      </DelayedSkeleton>
    );
  }
  return (
    <DelayedSkeleton>
      <div className={STATS}>
        {["Total tokens", "Model calls", "Tool calls", "Estimated cost"].map((label) => (
          <Stat key={label} label={label} value={<Skeleton className="my-[3px] h-[21px] w-[90px]" />} />
        ))}
      </div>
      <ChartCard>
        <Skeleton className="aspect-[980/300] w-full !rounded-[10px]" />
      </ChartCard>
    </DelayedSkeleton>
  );
}

export default function CostsPanel() {
  const [range, setRange] = useState<RangeKey>("30d");
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PanelState>({ kind: "loading" });
  const [tab, setTab] = useState<string>("overview");
  const phone = useIsPhone();
  const main = tab === "overview";

  useEffect(() => {
    const controller = new AbortController();
    const days = rangeDays(range);
    const window = lastDays(days);
    void Promise.all([
      getUsageSummary(window, controller.signal),
      getUsageByAgent(window, controller.signal),
      getUsageByTask(window, 20, controller.signal),
      getUsageDaily(days, controller.signal),
      getUsagePricing(controller.signal),
      getUsageBudget(controller.signal),
      getUsageAlerts(controller.signal),
    ])
      .then(([summary, agents, tasks, daily, pricing, budget, alerts]) => {
        if (controller.signal.aborted) return;
        setState({ kind: "ready", data: { summary, agents, tasks, daily, pricing, budget, alerts } });
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setState({ kind: "error", message: errorMessage(reason) });
      });
    return () => controller.abort();
  }, [range, attempt]);

  const refresh = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((value) => value + 1);
  }, []);

  const usage = tab === "overview" || tab === "by-agent" || tab === "by-task";

  return (
    <PanelFrame
      title={phone && !main ? (TABS.find((item) => item.id === tab)?.label ?? "") : "Cost Manager"}
      subtitle="Costs are estimates based on token usage and the prices you set."
      onBack={main ? undefined : () => setTab("overview")}
      tabs={phone ? undefined : TABS}
      active={tab}
      onTab={setTab}
      busy={state.kind === "loading"}
    >
      {usage && (
        <Pills
          label="Date range"
          items={RANGES}
          value={range}
          onChange={(value) => {
            if (value === range) return;
            setState({ kind: "loading" });
            setRange(value);
          }}
          className="my-[18px] max-lg:mb-3.5 max-lg:mt-0"
        />
      )}
      <div className={usage ? "" : "pt-5 max-lg:pt-0"}>
        {state.kind === "loading" ? (
          <LoadingBody tab={tab} />
        ) : state.kind === "error" ? (
          <PanelError message={state.message} onRetry={refresh} />
        ) : (
          <div key={tab} className="ui-fade-in">
            <Alerts alerts={state.data.alerts.items} />
            {tab === "overview" && <Overview data={state.data} />}
            {phone && main && (
              <div className="m-group !mx-0 !mb-4">
                {TABS.slice(2).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className="ui-focus m-row focus-visible:-outline-offset-2"
                  >
                    <span className="flex-1">{item.label}</span>
                    <Icon name="chevronRight" size={16} className="text-text-secondary" />
                  </button>
                ))}
              </div>
            )}
            {tab === "by-agent" && <ByAgent agents={state.data.agents} />}
            {tab === "by-task" && <ByTask tasks={state.data.tasks} />}
            {tab === "model-prices" && <Prices pricing={state.data.pricing} onChanged={refresh} />}
            {tab === "budget" && <Budget budget={state.data.budget} onChanged={refresh} />}
          </div>
        )}
      </div>
    </PanelFrame>
  );
}
