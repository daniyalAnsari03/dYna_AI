"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import McpApprovalCard from "@/components/connectors/McpApprovalCard";
import Skeleton from "@/components/ui/Skeleton";
import {
  APP_HEIGHT, APP_PROTOCOL, appContext, appDocument, appLink, callFromApp, loadApp, messageText, proposeMessage,
  type AppCallAnswer, type AppPage, type AppWindow,
} from "@/lib/mcpApp";
import { fieldLabel } from "@/lib/toolSteps";
import CardHead, { CARD_BOX } from "./CardHead";

type Rpc = { jsonrpc?: unknown; id?: string | number; method?: unknown; params?: unknown };
type Question = Extract<AppCallAnswer, { needs_approval: true }>;
const refused = (text: string) => ({ content: [{ type: "text", text }], isError: true });

function AppFrame({ item, page }: { item: AppWindow; page: AppPage }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const loads = useRef(0);
  const answerQuestion = useRef<((result: Record<string, unknown>) => void) | null>(null);
  const [height, setHeight] = useState(APP_HEIGHT.start);
  const [closed, setClosed] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [busy, setBusy] = useState<"approve" | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [source] = useState(() => appDocument(page));

  const send = useCallback((message: object) => {
    // the frame has no origin of its own; only this frame gets the message
    frame.current?.contentWindow?.postMessage({ jsonrpc: "2.0", ...message }, "*");
  }, []);

  useLayoutEffect(() => {
    const callTool = async (params: unknown): Promise<Record<string, unknown>> => {
      const { name, arguments: args } = (params ?? {}) as { name?: unknown; arguments?: Record<string, unknown> };
      if (typeof name !== "string") return refused("No tool was named.");
      if (answerQuestion.current !== null) return refused("Another action is waiting for the user.");
      try {
        const answer = await callFromApp(item, name, args ?? {});
        if (!("needs_approval" in answer)) return answer.result;
        if (answerQuestion.current !== null) return refused("Another action is waiting for the user.");
        return await new Promise((resolve) => {
          answerQuestion.current = resolve;
          setQuestion(answer);
        });
      } catch {
        return refused("This action is not possible here.");
      }
    };
    const listen = (event: MessageEvent) => {
      if (event.source === null || event.source !== frame.current?.contentWindow) return;
      const { jsonrpc, id, method, params } = (event.data ?? {}) as Rpc;
      if (jsonrpc !== "2.0" || typeof method !== "string") return;
      const reply = (result: object) => id !== undefined && send({ id, result });
      const fail = (code: number, message: string) => id !== undefined && send({ id, error: { code, message } });
      switch (method) {
        case "ui/initialize":
          reply({
            protocolVersion: APP_PROTOCOL,
            hostInfo: { name: "dYna AI", version: "1.0.0" },
            hostCapabilities: { openLinks: {}, serverTools: {}, message: { text: {} } },
            hostContext: appContext(frame.current?.clientWidth ?? 0),
          });
          break;
        case "ui/notifications/initialized":
          send({ method: "ui/notifications/tool-input", params: { arguments: page.arguments } });
          send({ method: "ui/notifications/tool-result", params: page.result });
          break;
        case "ui/notifications/size-changed": {
          const wanted = Number((params as { height?: unknown } | null)?.height);
          if (Number.isFinite(wanted)) setHeight(Math.min(APP_HEIGHT.most, Math.max(APP_HEIGHT.least, Math.ceil(wanted))));
          break;
        }
        case "tools/call":
          void callTool(params).then(reply);
          break;
        case "ui/open-link": {
          const target = appLink((params as { url?: unknown } | null)?.url);
          if (target === null) fail(-32000, "This link cannot be opened.");
          else {
            setLink(target);
            reply({});
          }
          break;
        }
        case "ui/message": {
          const text = messageText(params);
          if (text === "") fail(-32000, "Only text can be sent.");
          else {
            proposeMessage(text);
            reply({});
          }
          break;
        }
        case "ui/request-display-mode":
          reply({ mode: "inline" });
          break;
        case "ping":
          reply({});
          break;
        default:
          fail(-32601, "Method not found");
      }
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [item, page, send]);

  // the window follows the theme of dYna
  useEffect(() => {
    const observer = new MutationObserver(() =>
      send({ method: "ui/notifications/host-context-changed", params: appContext(frame.current?.clientWidth ?? 0) }));
    observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, [send]);

  const settle = (result: Record<string, unknown>) => {
    answerQuestion.current?.(result);
    answerQuestion.current = null;
    setQuestion(null);
    setBusy(null);
  };
  const allow = async () => {
    if (question === null) return;
    setBusy("approve");
    try {
      const answer = await callFromApp(item, question.tool, question.arguments, question.hash);
      settle("result" in answer ? answer.result : refused("The action was not allowed."));
    } catch {
      settle(refused("The action could not run."));
    }
  };

  return (
    <>
      <section aria-label={fieldLabel(item.tool)} className={CARD_BOX}>
        <CardHead icon="node" title={fieldLabel(item.tool)} subtitle={`${item.connection} · Custom MCP`} />
        {closed ? (
          <p className="px-[18px] py-4 text-[14px] text-text-secondary max-lg:px-[15px]">
            This window was closed because it tried to open another page.
          </p>
        ) : (
          <iframe
            ref={frame}
            title={`${item.connection}: ${fieldLabel(item.tool)}`}
            srcDoc={source}
            // no allow-same-origin: the page can never reach dYna, its storage or the login
            sandbox="allow-scripts allow-forms"
            referrerPolicy="no-referrer"
            // a second load means that the page left for another address
            onLoad={() => {
              loads.current += 1;
              if (loads.current > 1) setClosed(true);
            }}
            className="block w-full border-0 bg-transparent"
            style={{ height }}
          />
        )}
        {link !== null && (
          <div className="flex flex-wrap items-center gap-2 border-t border-card-line bg-card-strip px-[18px] py-3 text-[13px] max-lg:px-[15px]">
            <span className="min-w-0 flex-1 text-text-secondary [overflow-wrap:anywhere]">{link}</span>
            <button type="button" onClick={() => setLink(null)} className="ui-ghost">Close</button>
            <a href={link} target="_blank" rel="noopener noreferrer" onClick={() => setLink(null)} className="ui-btn">Open link</a>
          </div>
        )}
      </section>
      {question !== null && (
        <McpApprovalCard
          payload={{
            connection_name: question.connection, tool: question.tool, title: question.title, arguments: question.arguments,
          }}
          busy={busy}
          notice={null}
          onApprove={() => void allow()}
          onReject={() => settle(refused("The user did not allow this action. Nothing was done."))}
        />
      )}
    </>
  );
}

/** The window of one tool of an own server. It loads when the reader gets near it. */
export default function McpApp({ item }: { item: AppWindow }) {
  const box = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const [page, setPage] = useState<AppPage | null>(null);
  const [failed, setFailed] = useState(false);
  const { callId, taskId } = item;

  useEffect(() => {
    if (near || box.current === null) return;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setNear(true), { rootMargin: "600px" });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [near]);

  useEffect(() => {
    if (!near || failed) return;
    let left = false;
    loadApp({ callId, taskId, connection: "", tool: "" }).then(
      (found) => !left && setPage(found),
      () => !left && setFailed(true),
    );
    return () => {
      left = true;
    };
  }, [near, failed, callId, taskId]);

  if (page !== null) return <AppFrame item={item} page={page} />;
  return (
    <section ref={box} aria-label={fieldLabel(item.tool)} className={CARD_BOX}>
      <CardHead icon="node" title={fieldLabel(item.tool)} subtitle={`${item.connection} · Custom MCP`} />
      {failed ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 px-[18px] py-4 text-[14px] max-lg:px-[15px]">
          <span className="min-w-0 flex-1 text-text-secondary">This window could not be opened. The connector may be off or not reachable.</span>
          <button type="button" onClick={() => setFailed(false)} className="ui-ghost">Try again</button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 px-[18px] py-4 max-lg:px-[15px]" style={{ height: APP_HEIGHT.start }}>
          <Skeleton className="h-3.5 w-1/3" />
          <Skeleton className="h-3.5 w-2/3" />
          <Skeleton className="h-3.5 w-1/2" />
        </div>
      )}
    </section>
  );
}
