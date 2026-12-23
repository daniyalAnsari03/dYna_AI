import type { ToolCall } from "@/lib/types";

/** Turns saved tool calls into the readable steps shown above an answer. */

export type StepField = { label: string; value: string };
export type StepGroup = { title: string | null; fields: StepField[] };

export type ToolStep = {
  id: string;
  /** Name of the tool, for the icon of the step. */
  tool?: string;
  /** Short plain line for a step with nothing to open. */
  note: string | null;
  source: string | null;
  title: string;
  detail: string | null;
  status: ToolCall["status"];
  request: StepGroup[];
  response: StepGroup[];
  raw: string | null;
};

const TITLES: Record<string, string> = {
  list_tables: "List tables",
  describe_table: "Describe a table",
  show_rows: "Show rows",
  count_rows: "Count rows",
  sum_and_group: "Sum and group",
  add_row: "Add a row",
  update_row: "Update a row",
  delete_row: "Delete a row",
};

/** Tools of a normal chat: what is happening, what was done, what did not work. */
const ACTIONS: Record<string, Record<ToolCall["status"], string>> = {
  calculate: { running: "Checking the sums", ok: "Checked the sums", failed: "Could not check the sums" },
  web_search: { running: "Searching the web", ok: "Searched the web", failed: "Could not search the web" },
  image_search: { running: "Searching for images", ok: "Searched for images", failed: "Could not search for images" },
  create_pdf: { running: "Creating a PDF", ok: "Created a PDF", failed: "Could not create the PDF" },
  create_xlsx: {
    running: "Creating a spreadsheet",
    ok: "Created a spreadsheet",
    failed: "Could not create the spreadsheet",
  },
  create_md: { running: "Creating a Markdown file", ok: "Created a Markdown file", failed: "Could not create the Markdown file" },
  send_email: { running: "Preparing the email", ok: "Sent the email", failed: "Email not sent" },
};

const DATABASE_CALLS = new Set([
  "ask_database", "list_tables", "describe_table", "show_rows", "count_rows",
  "sum_and_group", "add_row", "update_row", "delete_row",
]);

/** Every call to an own MCP server of the user; the input names the server and its tool. */
export const MCP_CALL = "mcp_call";

/** Internal names of every tool; they are never shown to the user. */
export const TOOL_NAMES: readonly string[] = [
  ...new Set([...DATABASE_CALLS, ...Object.keys(TITLES), ...Object.keys(ACTIONS), "start_team", MCP_CALL]),
];

type Fields = Record<string, unknown>;

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Tool inputs are saved as JSON text by most tools and as objects by some. */
function parse(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const text = value.trim();
  if (!text.startsWith("{") && !text.startsWith("[")) return value;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return value;
  }
}

/** What the agent wrote right before this call. */
export function introOf(ask: ToolCall): string | null {
  const input = parse(ask.input);
  if (!isFields(input) || typeof input.intro !== "string") return null;
  const text = input.intro.trim();
  return text === "" ? null : text;
}

/** The connector this answer used, known from the first call on. */
export function loadedConnector(calls: readonly ToolCall[]): { name: string; mcp: boolean } | null {
  for (const call of calls) {
    const mcp = call.tool_name === MCP_CALL;
    if (!mcp && !DATABASE_CALLS.has(call.tool_name)) continue;
    const input = parse(call.input);
    if (isFields(input) && typeof input.connection === "string" && input.connection !== "") {
      return { name: input.connection, mcp };
    }
  }
  return null;
}

export function loadedDatabase(calls: readonly ToolCall[]): string | null {
  return loadedConnector(calls)?.name ?? null;
}

const DOING: Record<string, string> = {
  add: "Adding", archive: "Archiving", book: "Booking", cancel: "Cancelling", change: "Changing",
  check: "Checking", close: "Closing", count: "Counting", create: "Creating", delete: "Deleting",
  edit: "Editing", fetch: "Fetching", find: "Finding", get: "Getting", list: "Listing", make: "Making",
  move: "Moving", open: "Opening", read: "Reading", remove: "Removing", search: "Searching",
  send: "Sending", set: "Setting", show: "Showing", update: "Updating", write: "Writing",
};

/** What a tool of an own server does, from its name: "update_product" is "Updating product". */
export function mcpLabel(call: ToolCall): string | null {
  const input = parse(call.input);
  if (call.tool_name !== MCP_CALL || !isFields(input) || typeof input.tool !== "string") return null;
  const [verb, ...rest] = input.tool
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const doing = verb !== undefined && Object.hasOwn(DOING, verb) ? DOING[verb] : null;
  return doing === null || rest.length === 0 ? null : [doing, ...rest].join(" ").slice(0, 80);
}

/** The table a database call read, for example "categories". */
export function calledTable(call: ToolCall): string | null {
  const input = parse(call.input);
  if (!isFields(input) || typeof input.table !== "string") return null;
  // "public.categories" is the table "categories" for the reader
  const name = input.table.split(".").pop()?.trim() ?? "";
  return name === "" ? null : name;
}

/** The label the agent gave one database check, for example "Checking orders and stock". */
export function stepLabel(ask: ToolCall): string | null {
  const input = parse(ask.input);
  if (!isFields(input) || typeof input.step !== "string") return null;
  const text = input.step.trim().replace(/[.…]+$/, "");
  return text === "" ? null : text.length > 80 ? `${text.slice(0, 79)}…` : text;
}

export type CallGroup = { intro: string | null; calls: ToolCall[] };

/** One group per database check or written line, with the calls that belong to it. */
export function callGroups(calls: readonly ToolCall[]): CallGroup[] {
  const groups: CallGroup[] = [];
  for (const call of calls) {
    const last = groups[groups.length - 1];
    if (call.tool_name === "ask_database") {
      // A call saved just before its database check still belongs to that check.
      if (last !== undefined && !last.calls.some((item) => item.tool_name === "ask_database")) {
        last.intro = introOf(call);
        last.calls.unshift(call);
      } else {
        groups.push({ intro: introOf(call), calls: [call] });
      }
    } else if (last !== undefined && introOf(call) === null) {
      last.calls.push(call);
    } else {
      groups.push({ intro: introOf(call), calls: [call] });
    }
  }
  return groups;
}

export function fieldLabel(key: string): string {
  const text = key.replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function fieldValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value) && value.every((entry) => !isFields(entry) && !Array.isArray(entry))) {
    return value.length === 0 ? "None" : value.map(String).join(", ");
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function toGroups(value: unknown, fallbackLabel: string): StepGroup[] {
  if (value === null || value === undefined || value === "") return [];
  if (!isFields(value)) {
    return [{ title: null, fields: [{ label: fallbackLabel, value: fieldValue(value) }] }];
  }
  const plain: StepField[] = [];
  const groups: StepGroup[] = [];
  for (const [key, entry] of Object.entries(value)) {
    if (Array.isArray(entry) && entry.length > 0 && entry.every(isFields)) {
      entry.forEach((row, index) => {
        groups.push({
          title: entry.length === 1 ? fieldLabel(key) : `${fieldLabel(key)} ${index + 1}`,
          fields: Object.entries(row).map(([label, cell]) => ({
            label: fieldLabel(label),
            value: fieldValue(cell),
          })),
        });
      });
    } else {
      plain.push({ label: fieldLabel(key), value: fieldValue(entry) });
    }
  }
  return plain.length > 0 ? [{ title: null, fields: plain }, ...groups] : groups;
}

/** Readable fields of a saved request, for the approval card. */
export function requestGroups(request: Record<string, unknown> | null): StepGroup[] {
  if (request === null) return [];
  const rest = Object.fromEntries(Object.entries(request).filter(([key]) => key !== "connection"));
  return toGroups(rest, "Input");
}

export function toolSteps(calls: readonly ToolCall[]): ToolStep[] {
  const steps = calls.map((call): ToolStep => {
    const input = parse(call.input);
    const parsed = parse(call.output);
    // A data card is drawn by DataCards; it is not repeated in the step.
    const output =
      isFields(parsed) && "card" in parsed
        ? Object.fromEntries(Object.entries(parsed).filter(([key]) => key !== "card"))
        : parsed;
    const base = { id: call.id, tool: call.tool_name, status: call.status, note: null, source: null, detail: null };
    if (call.tool_name === "ask_database") {
      // The answer itself is shown below the steps, so it is not repeated here.
      return {
        ...base,
        note: call.status === "failed" ? "Could not finish the database check." : "Checking your connected database.",
        title: "Database",
        request: [],
        response: [],
        raw: null,
      };
    }
    if (call.tool_name === MCP_CALL && isFields(input)) {
      const sent = isFields(input.arguments) ? input.arguments : {};
      const result = output ?? call.result_summary ?? null;
      return {
        ...base,
        source: typeof input.connection === "string" ? input.connection : null,
        title: typeof input.tool === "string" ? input.tool : "Connector",
        request: toGroups(sent, "Input"),
        response: toGroups(result, "Result"),
        raw: JSON.stringify({ request: sent, response: result }, null, 2),
      };
    }
    const request = isFields(input) ? { ...input } : input;
    let source: string | null = null;
    if (isFields(request) && typeof request.connection === "string") {
      source = request.connection;
      delete request.connection;
    }
    // Shown above the steps, so not repeated as a field.
    if (isFields(request)) delete request.intro;
    const summary = parse(call.input_summary ?? null);
    const fields = isFields(request) ? request : isFields(summary) ? summary : null;
    const detail = fields !== null
      ? [fields.table, fields.query, fields.filename, fields.subject].find(
          (value): value is string => typeof value === "string" && value.length > 0,
        ) ?? null
      : null;
    const result = output ?? call.result_summary ?? null;
    return {
      ...base,
      source,
      title: ACTIONS[call.tool_name]?.[call.status] ?? TITLES[call.tool_name] ?? fieldLabel(call.tool_name),
      detail,
      request: toGroups(request, "Input"),
      response: toGroups(result, "Result"),
      raw: JSON.stringify({ request: request ?? null, response: result }, null, 2),
    };
  });
  // "Loaded <database>" goes right before the first call on that database.
  const first = steps.findIndex((step) => step.source !== null);
  if (first >= 0) {
    steps.splice(first, 0, {
      id: `loaded-${steps[first].id}`,
      ...(steps[first].tool === MCP_CALL ? { tool: MCP_CALL } : {}),
      status: "ok",
      note: "Loaded",
      source: null,
      title: "Loaded",
      detail: steps[first].source,
      request: [],
      response: [],
      raw: null,
    });
  }
  return steps;
}

/** The name of a step, with the database it ran on: "My Store: Show rows". */
export function stepName(step: ToolStep): string {
  return step.source === null ? step.title : `${step.source}: ${step.title}`;
}

/** What the user did in the window of a connector; it is no step of the answer. */
export function byWindow(call: ToolCall): boolean {
  const input = parse(call.input);
  return isFields(input) && input.from_app === true;
}

/** "My Shop: get_sales, list_orders": every tool of a connector that ran is named. */
function connectorHeadline(steps: readonly ToolStep[]): string | null {
  const used = steps.filter((step) => step.tool === MCP_CALL && step.source !== null);
  const last = used[used.length - 1];
  if (last === undefined || last !== steps[steps.length - 1]) return null;
  const names = [...new Set(used.filter((step) => step.source === last.source).map((step) => step.title))];
  if (names.length < 2) return null;
  const more = names.length - 3;
  return `${last.source}: ${names.slice(0, 3).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

/** The one line shown while the steps are closed. */
export function stepsHeadline(steps: readonly ToolStep[]): string {
  const connector = connectorHeadline(steps);
  if (connector !== null) return connector;
  // Only the latest step, so the line changes as the agent works.
  const last = steps[steps.length - 1];
  if (last === undefined) return "";
  if (last.note !== null) return last.detail === null ? last.note : `${last.note} ${last.detail}`;
  const label = stepName(last);
  return last.detail === null ? label : `${label} ${last.detail}`;
}
