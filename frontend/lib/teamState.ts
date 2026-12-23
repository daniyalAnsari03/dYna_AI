import type {
  SubtaskStatus,
  SubtaskView,
  TaskDetail,
  TaskSubtask,
  TeamAgentState,
  TeamAgentView,
  TeamState,
  TeamTool,
} from "./types";

const TEAM_TOOLS: readonly TeamTool[] = ["web_search", "create_pdf", "create_xlsx", "create_md"];
const SUBTASK_STATUSES: readonly SubtaskStatus[] = [
  "waiting",
  "working",
  "done",
  "failed",
  "skipped",
];

export const EMPTY_TEAM_STATE: TeamState = { team: null, subtasks: [] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function isTeamTool(value: string): value is TeamTool {
  return TEAM_TOOLS.includes(value as TeamTool);
}

function asTeamTools(value: unknown): TeamTool[] {
  return asStringArray(value).filter(isTeamTool);
}

function asSubtaskStatus(value: unknown): SubtaskStatus {
  return typeof value === "string" && SUBTASK_STATUSES.includes(value as SubtaskStatus)
    ? (value as SubtaskStatus)
    : "waiting";
}

function asAgentStatus(value: unknown): TeamAgentState["status"] {
  if (value === "running" || value === "done" || value === "failed") return value;
  return "planned";
}

function memberFromEvent(
  value: unknown,
  index: number,
): TeamAgentState {
  const row = isRecord(value) ? value : {};
  const position = asNumber(row.position) || index + 1;
  return {
    id: `position-${position}`,
    instance_id: asString(row.instance_id),
    template: asString(row.template),
    name: asString(row.name) || asString(row.template),
    position,
    tools: asTeamTools(row.tools),
    focus: null,
    status: "planned",
    started_at: null,
    finished_at: null,
    output: null,
    error: null,
  };
}

export function normalizeTeam(value: unknown): TeamState["team"] {
  if (!isRecord(value) || !Array.isArray(value.members)) return null;
  const members: TeamAgentState[] = value.members.filter(isRecord).map((row) => ({
    id: asString(row.id),
    instance_id: asString(row.instance_id),
    template: asString(row.template),
    name: asString(row.name),
    position: asNumber(row.position),
    tools: asTeamTools(row.tools),
    focus: asNullableString(row.focus),
    status: asAgentStatus(row.status),
    started_at: asNullableString(row.started_at),
    finished_at: asNullableString(row.finished_at),
    output: null,
    error: null,
  }));
  if (members.length === 0) return null;
  return {
    source: value.source === "fallback" ? "fallback" : "planned",
    attempts: value.attempts === 2 ? 2 : 1,
    members,
  };
}

export function normalizeSubtasks(value: unknown): TaskSubtask[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((row) => ({
    id: asString(row.id),
    task_id: asString(row.task_id),
    user_id: asString(row.user_id),
    subtask_key: asString(row.subtask_key),
    title: asString(row.title),
    agent_instance_id: asString(row.agent_instance_id),
    depends_on: asStringArray(row.depends_on),
    status: asSubtaskStatus(row.status),
    output: asNullableString(row.output),
    error: asNullableString(row.error),
    attempt: asNumber(row.attempt),
    created_at: asString(row.created_at),
    started_at: asNullableString(row.started_at),
    finished_at: asNullableString(row.finished_at),
  })).filter((row) => row.id !== "");
}

export function teamStateFromDetail(detail: TaskDetail): TeamState {
  return {
    team: normalizeTeam(detail.team),
    subtasks: normalizeSubtasks(detail.subtasks),
  };
}

/**
 * Detail is authoritative, but a response captured before the team was
 * planned must not erase state already delivered by SSE.
 */
export function mergeTeamState(current: TeamState, detail: TaskDetail): TeamState {
  const next = teamStateFromDetail(detail);
  if (next.team === null && current.team !== null) {
    return {
      team: current.team,
      subtasks: next.subtasks.length > 0 ? next.subtasks : current.subtasks,
    };
  }
  if (next.team === null || current.team === null) return next;
  const previousMembers = current.team.members;
  const members = next.team.members.map((member) => {
    const previous = previousMembers.find((item) =>
      member.instance_id !== ""
        ? item.instance_id === member.instance_id
        : item.position === member.position,
    );
    return {
      ...member,
      instance_id: member.instance_id || previous?.instance_id || "",
    };
  });
  return { ...next, team: { ...next.team, members } };
}

function agentIndex(
  state: TeamState,
  data: Record<string, unknown>,
): number {
  if (state.team === null) return -1;
  const members = state.team.members;
  const instanceId = asString(data.instance_id);
  if (instanceId !== "") {
    const byInstance = members.findIndex(
      (member) => member.instance_id === instanceId,
    );
    if (byInstance >= 0) return byInstance;
  }
  const canUseLegacy = (member: TeamAgentState) =>
    instanceId === "" || member.instance_id === "";
  const position = asNumber(data.position);
  if (position > 0) {
    const byPosition = members.findIndex(
      (member) => canUseLegacy(member) && member.position === position,
    );
    if (byPosition >= 0) return byPosition;
  }
  const template = asString(data.template);
  const name = asString(data.agent);
  return members.findIndex(
    (member) =>
      canUseLegacy(member) &&
      ((template !== "" && member.template === template) ||
        (name !== "" && member.name === name)),
  );
}

function patchAgent(
  state: TeamState,
  index: number,
  patch: Partial<Pick<TeamAgentState, "status" | "output" | "error">>,
): TeamState {
  if (state.team === null || index < 0) return state;
  const members = [...state.team.members];
  members[index] = { ...members[index], ...patch };
  return { ...state, team: { ...state.team, members } };
}

type SubtaskPatch = Partial<
  Pick<
    TaskSubtask,
    "status" | "output" | "error" | "attempt" | "agent_instance_id" | "title"
  >
>;

function upsertSubtask(
  state: TeamState,
  data: Record<string, unknown>,
  patch: SubtaskPatch,
): TeamState {
  const id = asString(data.subtask_id);
  if (id === "") return state;
  const index = state.subtasks.findIndex((row) => row.id === id);
  if (index >= 0) {
    const subtasks = [...state.subtasks];
    subtasks[index] = { ...subtasks[index], ...patch };
    return { ...state, subtasks };
  }
  const row: TaskSubtask = {
    id,
    task_id: asString(data.task_id),
    user_id: "",
    subtask_key: "",
    title: patch.title ?? asString(data.title),
    agent_instance_id: patch.agent_instance_id ?? "",
    depends_on: [],
    status: patch.status ?? "waiting",
    output: patch.output ?? null,
    error: patch.error ?? null,
    attempt: patch.attempt ?? 0,
    created_at: "",
    started_at: null,
    finished_at: null,
  };
  return { ...state, subtasks: [...state.subtasks, row] };
}

/** Applies one additive team event; unknown events leave the state untouched. */
export function applyTeamEvent(
  state: TeamState,
  name: string,
  data: unknown,
): TeamState {
  if (!isRecord(data)) return state;

  if (name === "team_planned") {
    if (!Array.isArray(data.agents)) return state;
    const incoming = data.agents.map(memberFromEvent);
    if (incoming.length === 0) return state;
    const existing = state.team;
    const reusable =
      existing !== null &&
      existing.members.length === incoming.length &&
      existing.members.every(
        (member, index) =>
          member.position === incoming[index].position &&
          member.template === incoming[index].template,
      );
    const members = reusable
      ? existing.members.map((member, index) => ({
          ...member,
          instance_id: incoming[index].instance_id || member.instance_id,
          name: incoming[index].name || member.name,
          tools: incoming[index].tools.length > 0 ? incoming[index].tools : member.tools,
        }))
      : incoming;
    return {
      ...state,
      team: {
        source: data.source === "fallback" ? "fallback" : "planned",
        attempts: data.attempts === 2 ? 2 : 1,
        members,
      },
    };
  }

  if (name === "agent_started") {
    return patchAgent(state, agentIndex(state, data), { status: "running" });
  }
  if (name === "agent_done") {
    return patchAgent(state, agentIndex(state, data), {
      status: "done",
      output: asNullableString(data.output),
    });
  }
  if (name === "agent_failed") {
    return patchAgent(state, agentIndex(state, data), {
      status: "failed",
      error: asNullableString(data.error),
    });
  }

  if (name === "subtask_started") {
    return upsertSubtask(state, data, {
      status: "working",
      agent_instance_id: asString(data.agent_instance_id),
      attempt: asNumber(data.attempt),
      error: null,
      output: null,
    });
  }
  if (name === "subtask_done") {
    return upsertSubtask(state, data, {
      status: "done",
      output: asNullableString(data.output),
      error: null,
    });
  }
  if (name === "subtask_failed") {
    return upsertSubtask(state, data, {
      status: "failed",
      error: asNullableString(data.error),
      attempt: asNumber(data.attempt),
    });
  }
  if (name === "subtask_skipped") {
    return upsertSubtask(state, data, {
      status: "skipped",
      error: asNullableString(data.reason),
    });
  }

  return state;
}

export function agentViews(state: TeamState): TeamAgentView[] {
  if (state.team === null) return [];
  const subtasks = subtaskViews(state);
  return state.team.members.map((member) => {
    const view: TeamAgentView = {
      key: member.id || `position-${member.position}`,
      instanceId: asString(member.instance_id),
      name: member.name || member.template,
      template: member.template,
      position: member.position,
      status:
        member.status === "running"
          ? "working"
          : member.status === "planned"
            ? "waiting"
            : member.status,
      output: member.output,
      error: member.error,
    };
    const own = subtasksForAgent(subtasks, view);
    if (own.length === 0) return view;
    if (own.every((row) => row.status === "done")) {
      return { ...view, status: "done" };
    }
    if (view.status === "waiting") {
      if (own.some((row) => row.status === "working")) {
        return { ...view, status: "working" };
      }
      if (own.every((row) => row.status === "failed")) {
        return { ...view, status: "failed" };
      }
    }
    return view;
  });
}

export function subtaskViews(state: TeamState): SubtaskView[] {
  return state.subtasks.map((row) => ({
    id: row.id,
    key: row.subtask_key,
    title: row.title,
    status: row.status,
    output: row.output,
    error: row.error,
    attempt: row.attempt,
    agentInstanceId: row.agent_instance_id,
    dependsOn: row.depends_on,
  }));
}

export function subtasksForAgent(
  subtasks: SubtaskView[],
  member: TeamAgentView,
): SubtaskView[] {
  if (member.instanceId !== "") {
    return subtasks.filter((row) => row.agentInstanceId === member.instanceId);
  }
  const keys = new Set([member.key, `agent-${member.position}`]);
  return subtasks.filter((row) => keys.has(row.agentInstanceId));
}

export function dependencyHint(
  subtask: SubtaskView,
  subtasks: SubtaskView[],
): string {
  const titles: string[] = [];
  for (const dependency of subtask.dependsOn) {
    const match =
      subtasks.find((row) => row.key !== "" && row.key === dependency) ??
      subtasks.find((row) => row.id === dependency);
    if (match && !titles.includes(match.title)) titles.push(match.title);
  }
  return titles.length > 0 ? `after: ${titles.join(", ")}` : "";
}

export function teamSummary(state: TeamState): string {
  const agents = state.team?.members.length ?? 0;
  const subtasks = state.subtasks.length;
  const failed =
    (state.team?.members.filter((member) => member.status === "failed").length ?? 0) +
    state.subtasks.filter((row) => row.status === "failed").length;
  const parts = [
    `Team: ${agents} ${agents === 1 ? "agent" : "agents"}, ${subtasks} ${subtasks === 1 ? "subtask" : "subtasks"}`,
  ];
  if (failed > 0) parts.push(`${failed} failed`);
  return parts.join(", ");
}
