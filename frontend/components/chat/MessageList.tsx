"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getTask } from "@/lib/api";
import { taskNotFoundMessage } from "@/lib/errors";
import { EMPTY_REVIEW_STATE, reviewStateFromDetail } from "@/lib/reviewState";
import { deriveRunStatus } from "@/lib/runStatus";
import { runActivity } from "@/lib/runSteps";
import { EMPTY_TEAM_STATE, teamStateFromDetail } from "@/lib/teamState";
import { openPanel } from "@/lib/panels";
import type {
  ApprovalDecision,
  ApprovalDecisionResponse,
  ApprovalRecord,
  PendingApproval,
  ReviewState,
  TaskDetail,
  TaskSubtask,
  TeamState,
} from "@/lib/types";
import ApprovalCard, { ApprovalDecisionLine } from "./ApprovalCard";
import { CHAT_SIZE } from "./chatSize";
import ChatSkeleton from "./ChatSkeleton";
import { cleanAnswer } from "./cleanAnswer";
import { CHAT_COPY, FINAL_STATUSES } from "./constants";
import MarkdownAnswer from "./MarkdownAnswer";
import MessagePhotos, { type MessagePhoto } from "./MessagePhotos";
import PromptBubble from "./PromptBubble";
import ResultBlock, { ResultContent } from "./ResultBlock";
import RunTimeline from "./RunTimeline";
import StreamedText from "./StreamedText";
import { forgetOpenSteps } from "./ToolSteps";
import { cachedTurn, rememberTurn } from "./turnCache";
import { useFollowReply } from "./useFollowReply";

const TURN = "flex min-w-0 flex-col gap-3 max-lg:gap-[15px]";
const BUBBLE = "mb-2 max-lg:mb-0";
/** Space between the end of one answer and the next question. */
const NEXT_TURN = "mt-12 max-lg:mt-[45px]";

function isFinalStatus(status: string) {
  return FINAL_STATUSES.includes(status as (typeof FINAL_STATUSES)[number]);
}

/** A problem in the chat, with one way forward. */
function Notice({
  children,
  action,
  onAction,
}: {
  children: ReactNode;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div role="alert" className="ui-tile text-[14px] leading-[1.5]">
      <p>{children}</p>
      {action && (
        <button type="button" onClick={onAction} className="ui-ghost mt-3">
          {action}
        </button>
      )}
    </div>
  );
}

function MissingFiles({ checks }: { checks?: ReviewState["attempts"][number]["checks"] }) {
  const failed = checks?.find(
    (check) => check.id === "requested_file_exists" && check.status === "failed",
  );
  return failed ? (
    <Notice>Incomplete result. Some requested files were not created. {failed.detail}</Notice>
  ) : null;
}

/** An approved action is one of the steps; only a refused one leaves a line. */
function RefusedLines({ records }: { records: readonly ApprovalRecord[] }) {
  return records
    .filter((record) => ["rejected", "changes_requested", "expired"].includes(record.status))
    .map((record) => <ApprovalDecisionLine key={record.id} record={record} />);
}

export function PastTurn({ turn }: { turn: TaskDetail }) {
  const answer = cleanAnswer(turn.summary).summary;
  const activity = useMemo(
    () =>
      runActivity({
        calls: turn.tool_calls,
        ...teamStateFromDetail(turn),
        review: reviewStateFromDetail(turn),
        working: false,
      }),
    [turn],
  );
  const duration =
    turn.finished_at && turn.started_at
      ? Date.parse(turn.finished_at) - Date.parse(turn.started_at)
      : null;
  return (
    <section className={TURN}>
      <div className={BUBBLE}>
        <MessagePhotos photos={turn.images ?? []} />
        <PromptBubble goal={turn.goal} />
      </div>
      <MissingFiles checks={turn.reviews?.at(-1)?.checks} />
      <RunTimeline activity={activity} />
      <RefusedLines records={turn.approvals ?? []} />
      {answer && <MarkdownAnswer content={answer} />}
      {turn.error_message && <Notice>{turn.error_message}</Notice>}
      {turn.status === "completed" && (
        <ResultContent
          result={{
            task_id: turn.id,
            summary: answer,
            status: turn.status,
            time_ms: duration,
            tools_used: turn.tool_calls.length,
            files: turn.files ?? [],
          }}
          toolCalls={turn.tool_calls}
          copyText={answer}
        />
      )}
    </section>
  );
}

export type OpenTurn = {
  task: TaskDetail | null;
  loading: boolean;
  reconnecting: boolean;
  connectionLost: boolean;
  taskNotFound: boolean;
  team: TeamState["team"];
  subtasks: TaskSubtask[];
  reviewState: ReviewState;
  pendingApproval: PendingApproval | null;
  approvals: ApprovalRecord[];
  memorySuggestions: number;
};

/** Between Send and the answer of the server: the question and "Thinking". */
const JUST_SENT: OpenTurn = {
  ...EMPTY_TEAM_STATE,
  task: null,
  loading: false,
  reconnecting: false,
  connectionLost: false,
  taskNotFound: false,
  reviewState: EMPTY_REVIEW_STATE,
  pendingApproval: null,
  approvals: [],
  memorySuggestions: 0,
};

export type TurnActions = {
  onNewTask: () => void;
  onReconnect: () => void;
  /** Asks the same question again; undefined when there is none. */
  onRetry?: () => void;
  onDecideApproval: (id: string, decision: ApprovalDecision) => Promise<ApprovalDecisionResponse>;
  onRefreshApproval: () => void;
  onApprovalNotice: (id: string, action: string, message: string) => void;
};

/** The newest question: everything that can still change. */
function CurrentTurn({
  goal,
  photos,
  live,
  data,
  note = null,
  actions,
  children,
}: {
  goal: string;
  photos?: readonly MessagePhoto[];
  /** Asked on this page just now: its parts appear one after another. */
  live: boolean;
  data: OpenTurn;
  /** Said under the question while it is being sent, for example "Tools ready: Email". */
  note?: string | null;
  actions: TurnActions;
  children?: ReactNode;
}) {
  const { task, team, subtasks, reviewState, pendingApproval, connectionLost, taskNotFound } = data;
  const finished = task !== null && isFinalStatus(task.status);
  const working = !finished && !connectionLost;
  const status = useMemo(
    () => deriveRunStatus({ task, team, subtasks, reviewState, pendingApproval }),
    [task, team, subtasks, reviewState, pendingApproval],
  );
  const activity = useMemo(
    () => runActivity({ calls: task?.tool_calls ?? [], team, subtasks, review: reviewState, working }),
    [task?.tool_calls, team, subtasks, reviewState, working],
  );
  const answer = useMemo(() => cleanAnswer(task?.summary ?? null).summary, [task?.summary]);

  // Written softly when it was asked here, or when it ends while being watched.
  const [watched, setWatched] = useState(live);
  if (!watched && task !== null && !finished) setWatched(true);
  // The answer starts when the steps and cards above it are all shown.
  const [stepsShown, setStepsShown] = useState(false);
  const [answerShown, setAnswerShown] = useState(false);
  const showAnswer = useCallback(() => setStepsShown(true), []);
  const showResult = useCallback(() => setAnswerShown(true), []);

  useEffect(() => {
    if (task !== null) rememberTurn(task);
  }, [task]);

  const approval =
    pendingApproval !== null && task?.status !== "failed" ? (
      <ApprovalCard
        key={pendingApproval.id}
        approval={pendingApproval}
        calls={task?.tool_calls ?? []}
        onDecide={actions.onDecideApproval}
        onRefresh={actions.onRefreshApproval}
        onNotice={actions.onApprovalNotice}
      />
    ) : null;
  const showsAnswer = task?.status === "completed" && (stepsShown || !watched);

  return (
    <section
      data-live-turn={watched ? "" : undefined}
      // room under a new question, so it can glide to the top of the page
      className={live ? "min-h-[calc(100cqh-2px)]" : undefined}
    >
      <div className={TURN}>
        {goal && (
          <div className={`${BUBBLE} ${live ? "ui-rise-in" : ""}`}>
            <MessagePhotos photos={photos ?? task?.images ?? []} />
            <PromptBubble goal={goal} />
          </div>
        )}
        {note !== null && (
          <p className="rounded-[14px] border border-card-line bg-card px-[18px] py-3 text-[13px] text-text-secondary">
            {note}
          </p>
        )}
        {(task !== null || live) && !taskNotFound && (
          <RunTimeline
            activity={activity}
            working={working}
            live={live}
            statusText={data.reconnecting ? CHAT_COPY.reconnecting : status.text}
            approvalId={approval !== null ? (pendingApproval?.id ?? null) : null}
            approval={approval}
            {...(finished ? { onReady: showAnswer } : {})}
          />
        )}
        <RefusedLines
          records={data.approvals.filter((record) => record.id !== pendingApproval?.id)}
        />
        {showsAnswer && (
          <>
            <MissingFiles checks={reviewState.attempts.at(-1)?.checks} />
            <StreamedText content={answer} animate={watched} onSettled={showResult} />
          </>
        )}
        {showsAnswer && (answerShown || !watched) && (
          <div className={`flex flex-col gap-3 ${watched ? "ui-line-in" : ""}`}>
            {data.memorySuggestions > 0 && (
              <p className="text-[12px] text-text-secondary">
                {data.memorySuggestions} memory suggestion
                {data.memorySuggestions === 1 ? "" : "s"} saved for your review.{" "}
                <button
                  type="button"
                  onClick={() => openPanel("settings")}
                  className="ui-focus rounded-sm text-text underline underline-offset-2"
                >
                  Review in Settings
                </button>
              </p>
            )}
            <ResultBlock taskId={task.id} toolCalls={task.tool_calls ?? []} copyText={answer} />
          </div>
        )}
        {task?.status === "failed" && (
          <Notice
            {...(actions.onRetry ? { action: CHAT_COPY.tryAgain, onAction: actions.onRetry } : {})}
          >
            {task.error_message ?? CHAT_COPY.failed}
          </Notice>
        )}
        {taskNotFound && (
          <Notice action="New chat" onAction={actions.onNewTask}>
            {taskNotFoundMessage}
          </Notice>
        )}
        {connectionLost && (
          <Notice action={CHAT_COPY.reconnect} onAction={actions.onReconnect}>
            {CHAT_COPY.connectionLost}
          </Notice>
        )}
        {children}
        <span data-turn-end="" aria-hidden="true" className="-mt-3 block h-0 max-lg:-mt-[15px]" />
      </div>
    </section>
  );
}

/** The older questions of a chat; turns seen before are there at once. */
function useOlderTurns(ids: readonly string[]) {
  const key = ids.join(",");
  const [loaded, setLoaded] = useState<Record<string, TaskDetail | null>>({});

  useEffect(() => {
    const missing = key.split(",").filter((id) => id !== "" && cachedTurn(id) === undefined);
    if (missing.length === 0) return;
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      const found: Record<string, TaskDetail | null> = {};
      for (let index = 0; index < missing.length && !signal.aborted; index += 5) {
        const batch = missing.slice(index, index + 5);
        const results = await Promise.allSettled(batch.map((id) => getTask(id, signal)));
        results.forEach((result, position) => {
          const turn = result.status === "fulfilled" ? result.value : null;
          found[batch[position]] = turn;
          if (turn !== null) rememberTurn(turn);
        });
      }
      if (!signal.aborted) setLoaded((current) => ({ ...current, ...found }));
    };
    void load();
    return () => controller.abort();
  }, [key]);

  const rows: (TaskDetail | null | undefined)[] = ids.map(
    (id) => loaded[id] ?? cachedTurn(id) ?? loaded[id],
  );
  return {
    turns: rows.filter((turn): turn is TaskDetail => turn !== null && turn !== undefined),
    failed: rows.includes(null),
    pending: rows.includes(undefined),
  };
}

type MessageListProps = {
  /** Older questions of this chat, first one first. */
  previousIds: readonly string[];
  /** The newest question that has an id. */
  current: { key: string; goal: string; photos?: readonly MessagePhoto[]; live: boolean; data: OpenTurn } | null;
  /** A question that was sent and has no id from the server yet. */
  sending: { key: string; goal: string; photos?: readonly MessagePhoto[]; note?: string | null } | null;
  actions: TurnActions;
  /** Cards that need an answer before the next question can start. */
  children?: ReactNode;
};

export default function MessageList({
  previousIds,
  current,
  sending,
  actions,
  children,
}: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const older = useOlderTurns(previousIds);
  const liveKey = sending?.key ?? (current?.live ? current.key : null);
  useFollowReply(scrollRef, contentRef, liveKey);
  const [openedLive] = useState(liveKey !== null);
  // opened steps stay open for as long as this chat is on the screen
  useEffect(() => forgetOpenSteps, []);

  const newest = [
    ...(current ? [{ ...current, note: null, live: current.live && sending === null }] : []),
    ...(sending ? [{ ...sending, live: true, data: JUST_SENT }] : []),
  ];
  const waiting =
    liveKey === null &&
    (older.pending ||
      (current !== null &&
        current.data.loading &&
        !current.data.connectionLost &&
        !current.data.taskNotFound));

  return (
    <div
      ref={scrollRef}
      tabIndex={-1}
      className={`chat-scrollbar chat-fade min-h-0 flex-1 overflow-y-auto overscroll-contain pb-7 pt-2 outline-none [container-type:size] max-lg:pb-[164px] max-lg:pt-3 lg:[scrollbar-gutter:stable_both-edges] ${CHAT_SIZE.side}`}
    >
      <div ref={contentRef} className={`mx-auto w-full ${CHAT_SIZE.text}`}>
        {waiting ? (
          <ChatSkeleton />
        ) : (
          <div className={openedLive ? undefined : "ui-fade-in m-enter"}>
            {older.failed && (
              <p role="alert" className="mb-3 text-[13px] text-text-secondary">
                Some earlier messages could not be loaded.
              </p>
            )}
            {older.turns.map((turn, index) => (
              <div key={turn.id} className={index > 0 ? NEXT_TURN : undefined}>
                <PastTurn turn={turn} />
              </div>
            ))}
            {newest.map((turn, index) => (
              <div
                key={turn.key}
                className={older.turns.length + index > 0 ? NEXT_TURN : undefined}
              >
                <CurrentTurn
                  goal={turn.goal}
                  photos={turn.photos}
                  live={turn.live}
                  data={turn.data}
                  note={turn.note ?? null}
                  actions={actions}
                >
                  {index === newest.length - 1 ? children : null}
                </CurrentTurn>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
