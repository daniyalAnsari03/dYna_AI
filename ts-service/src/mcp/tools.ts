import type { GroupLabelSetting } from "./types.js";
import type { PermissionSetting } from "../connectors/repository.js";
import type { JsonValue } from "../db/repository.js";

/** The tool list of an MCP server, in the form dYna keeps it (data from outside, so everything is cut). */

export const MAX_STORED_TOOLS = 100;
const MAX_NAME = 128;
const MAX_TITLE = 120;
/** The end of a long description often says when to use the tool and how it asks for confirmation. */
const MAX_DESCRIPTION = 4_000;
const MAX_SCHEMA_CHARS = 8_000;

export type McpToolGroup = "read" | "write";
export type McpTool = {
  name: string;
  title: string | null;
  description: string;
  input_schema: Record<string, JsonValue>;
  group: McpToolGroup;
  /** Deletes something: starts as "Blocked". */
  deletes: boolean;
  /** Address of its window (MCP Apps); null without one, missing on a list read before 2026-12-24. */
  ui?: string | null;
  /** false: only for the windows of the server, never offered to the model. */
  model?: boolean;
  /** false: a window may not call it. */
  app?: boolean;
};

/** Read before dYna knew windows and long descriptions: the list is read once more. */
export const isOldList = (tools: readonly McpTool[]): boolean => tools.some((tool) => tool.ui === undefined);

const MAX_URI = 500;
function windowOf(meta: unknown): Pick<McpTool, "ui" | "model" | "app"> {
  const record = (value: unknown) => (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const ui = record(record(meta).ui);
  const uri = ui.resourceUri ?? record(meta)["ui/resourceUri"];
  const seenBy = Array.isArray(ui.visibility) ? ui.visibility : ["model", "app"];
  return {
    ui: typeof uri === "string" && uri.startsWith("ui://") && uri.length <= MAX_URI ? uri : null,
    model: seenBy.includes("model"),
    app: seenBy.includes("app"),
  };
}

const words = (name: string): string[] => name.replace(/([a-z0-9])([A-Z])/gu, "$1 $2").toLowerCase().split(/[^a-z0-9]+/u);
const DELETE_WORDS = new Set(["delete", "deletes", "del", "remove", "removes", "destroy", "drop", "purge", "erase", "wipe", "truncate", "trash", "clear"]);

const oneLine = (value: unknown, max: number): string => {
  const text = typeof value === "string" ? value.replace(/\s+/gu, " ").trim() : "";
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
};

function schemaOf(value: unknown): Record<string, JsonValue> {
  const empty = { type: "object", properties: {} } as Record<string, JsonValue>;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return empty;
  // the model API takes only a plain object at the top
  const { $schema: _schema, anyOf: _any, oneOf: _one, allOf: _all, enum: _enum, not: _not, ...rest } = value as Record<string, JsonValue>;
  const properties = rest.properties;
  const schema: Record<string, JsonValue> = {
    ...rest,
    type: "object",
    properties: typeof properties === "object" && properties !== null && !Array.isArray(properties) ? properties : {},
  };
  return JSON.stringify(schema).length <= MAX_SCHEMA_CHARS ? schema : empty;
}

export function toStoredTools(tools: readonly unknown[]): McpTool[] {
  const seen = new Set<string>();
  const kept: McpTool[] = [];
  for (const entry of tools) {
    if (typeof entry !== "object" || entry === null) continue;
    const { name, title, description, inputSchema, annotations, _meta: meta } = entry as Record<string, unknown>;
    if (typeof name !== "string" || name.trim() === "" || name.length > MAX_NAME || /[\u0000-\u001f]/u.test(name) || seen.has(name)) continue;
    seen.add(name);
    const hints = (typeof annotations === "object" && annotations !== null ? annotations : {}) as Record<string, unknown>;
    const deletes = words(name).some((word) => DELETE_WORDS.has(word));
    kept.push({
      name,
      title: oneLine(title ?? hints.title, MAX_TITLE) || null,
      description: oneLine(description, MAX_DESCRIPTION),
      input_schema: schemaOf(inputSchema),
      group: hints.readOnlyHint === true && !deletes ? "read" : "write",
      deletes,
      ...windowOf(meta),
    });
    if (kept.length === MAX_STORED_TOOLS) break;
  }
  return kept;
}

export type McpSettings = Record<string, PermissionSetting>;

export function settingOf(tool: McpTool, settings: McpSettings): PermissionSetting {
  return (Object.hasOwn(settings, tool.name) ? settings[tool.name] : undefined) ?? (tool.deletes ? "blocked" : "needs_approval");
}

/** After a new tool list: a tool that became a write tool is asked for again. */
export function settingsAfterRefresh(before: readonly McpTool[], after: readonly McpTool[], settings: McpSettings): McpSettings {
  const kept: McpSettings = { ...settings };
  for (const tool of after) {
    const old = before.find((entry) => entry.name === tool.name);
    if (tool.group === "write" && old?.group !== "write" && kept[tool.name] === "always_allow") delete kept[tool.name];
  }
  return kept;
}

export function groupSetting(tools: readonly McpTool[], settings: McpSettings, group: McpToolGroup): GroupLabelSetting {
  const values = new Set(tools.filter((tool) => tool.group === group).map((tool) => settingOf(tool, settings)));
  return values.size === 1 ? [...values][0]! : values.size === 0 ? "needs_approval" : "mixed";
}
