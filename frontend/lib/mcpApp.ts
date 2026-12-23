import { tsRequest } from "./api";
import type { ToolCall } from "./types";

/**
 * Windows of the user's own MCP servers (MCP Apps, protocol 2026-01-26): the
 * page of the server runs alone in a closed frame and speaks to dYna only
 * with messages. Everything it asks for goes through this file.
 */

export const APP_PROTOCOL = "2026-01-26";
export const APP_HEIGHT = { start: 320, least: 60, most: 720 };

type Csp = { connect: string[]; resource: string[]; frame: string[]; base: string[] };
export type AppPage = {
  html: string;
  csp: Csp;
  border: boolean;
  connection: string;
  tool: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
};
export type AppCallAnswer =
  | { result: Record<string, unknown> }
  | { needs_approval: true; hash: string; tool: string; title: string | null; connection: string; arguments: Record<string, unknown> };

export type AppWindow = { callId: string; taskId: string; connection: string; tool: string };

/** The steps of a run that have a window. */
export function appWindows(calls: readonly ToolCall[]): AppWindow[] {
  return calls.flatMap((call) => {
    const output = call.output;
    if (output === null || typeof output !== "object" || Array.isArray(output)) return [];
    const app = output.app as { connection?: unknown; tool?: unknown } | undefined;
    return typeof app?.connection === "string" && typeof app.tool === "string"
      ? [{ callId: call.id, taskId: call.task_id, connection: app.connection, tool: app.tool }]
      : [];
  });
}

const pages = new Map<string, Promise<AppPage>>();
const path = (item: AppWindow) => `/tasks/${encodeURIComponent(item.taskId)}/apps/${encodeURIComponent(item.callId)}`;

/** Read once per page: a chat draws its answers anew with every question. */
export function loadApp(item: AppWindow): Promise<AppPage> {
  const known = pages.get(item.callId);
  if (known !== undefined) return known;
  const page = tsRequest<AppPage>(path(item));
  pages.set(item.callId, page);
  page.catch(() => pages.delete(item.callId));
  return page;
}

export function callFromApp(item: AppWindow, tool: string, args: Record<string, unknown>, approved?: string): Promise<AppCallAnswer> {
  return tsRequest<AppCallAnswer>(`${path(item)}/call`, {
    method: "POST",
    body: JSON.stringify({ tool, arguments: args, ...(approved === undefined ? {} : { approved }) }),
  });
}

/** Nothing from outside unless the server named the address; never a form that leaves the frame. */
export function appPolicy({ connect, resource, frame, base }: Csp): string {
  const from = (list: string[], own = "") => [own, ...list].filter(Boolean).join(" ") || "'none'";
  return [
    "default-src 'none'",
    `script-src ${from(resource, "'unsafe-inline'")}`,
    `style-src ${from(resource, "'unsafe-inline'")}`,
    `img-src ${from(resource, "data: blob:")}`,
    `font-src ${from(resource, "data:")}`,
    `media-src ${from(resource, "data: blob:")}`,
    `connect-src ${from(connect)}`,
    `frame-src ${from(frame)}`,
    `base-uri ${from(base)}`,
    "object-src 'none'",
    "form-action 'none'",
  ].join("; ");
}

/**
 * The rules stand before the first byte of the page, so the page cannot loosen
 * them. The color scheme follows the frame: without it a browser paints a
 * white page behind the light text of the dark theme.
 */
export function appDocument(page: Pick<AppPage, "html" | "csp">): string {
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${appPolicy(page.csp).replace(/"/g, "&quot;")}"><meta name="color-scheme" content="light dark">${page.html}`;
}

/** Names of the protocol, filled with the colors of dYna. */
const STYLE_TOKENS: Record<string, string> = {
  "--color-background-primary": "--card",
  "--color-background-secondary": "--card-strip",
  "--color-background-tertiary": "--tile",
  "--color-background-inverse": "--btn",
  "--color-background-danger": "--bad-bg",
  "--color-background-success": "--ok-bg",
  "--color-text-primary": "--text",
  "--color-text-secondary": "--text-secondary",
  "--color-text-tertiary": "--text-secondary",
  "--color-text-inverse": "--btn-text",
  "--color-text-danger": "--bad",
  "--color-text-success": "--ok",
  "--color-border-primary": "--card-line",
  "--color-border-secondary": "--row-line",
  "--color-ring-primary": "--outline",
};

export function appContext(width: number): Record<string, unknown> {
  const root = document.documentElement;
  const style = getComputedStyle(root);
  const variables: Record<string, string> = { "--font-sans": "Inter, system-ui, sans-serif", "--border-radius-md": "9px", "--border-radius-lg": "14px" };
  for (const [name, token] of Object.entries(STYLE_TOKENS)) variables[name] = style.getPropertyValue(token).trim();
  return {
    theme: root.dataset.theme === "light" ? "light" : "dark",
    styles: { variables },
    displayMode: "inline",
    availableDisplayModes: ["inline"],
    containerDimensions: { width: Math.round(width), maxHeight: APP_HEIGHT.most },
    locale: navigator.language,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    platform: "web",
  };
}

/** Only a normal web address may be offered as a link. */
export function appLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.username === "" ? url.href : null;
  } catch {
    return null;
  }
}

const DRAFT = "dyna:draft";
/** A window proposes the next message; it is only written into the input, the user sends it. */
export function proposeMessage(text: string): void {
  window.dispatchEvent(new CustomEvent(DRAFT, { detail: text.slice(0, 4000) }));
}
export function onProposedMessage(take: (text: string) => void): () => void {
  const listen = (event: Event) => take(String((event as CustomEvent).detail));
  window.addEventListener(DRAFT, listen);
  return () => window.removeEventListener(DRAFT, listen);
}

/** The words of a "ui/message". */
export function messageText(params: unknown): string {
  const content = (params as { content?: unknown } | null)?.content;
  return (Array.isArray(content) ? content : [content])
    .map((part) => (part as { type?: unknown; text?: unknown } | null)?.type === "text" ? String((part as { text?: unknown }).text ?? "") : "")
    .join("\n").trim();
}
