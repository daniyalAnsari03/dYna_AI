"use client";

import { LayoutGroup, motion, useReducedMotion } from "framer-motion";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AppShell, { useShellData } from "@/components/shell/AppShell";
import { EASE_OUT } from "@/components/ui/Modal";
import { aiSent } from "@/lib/aiChoice";
import { createTask, decideApproval } from "@/lib/api";
import { loadChatLocks, openLockedChats, useChatLocks } from "@/lib/chatLocks";
import { getDisabledConnectors } from "@/lib/connectorPrefs";
import { getEngine } from "@/lib/engine";
import { friendlyErrorMessage } from "@/lib/errors";
import { onProposedMessage } from "@/lib/mcpApp";
import { getRequiredTools } from "@/lib/requiredTools";
import { closeSidePanel } from "@/lib/sidePanel";
import type { DisplayTask } from "@/lib/taskPreferences";
import type { ApprovalDecision, ApprovalDecisionResponse } from "@/lib/types";
import { loadedConnector } from "@/lib/toolSteps";
import { connectorsOn, refreshConnectors, switchToConnector } from "@/lib/useConnectors";
import { openChatAt } from "@/lib/phoneGo";
import { useIsPhone } from "@/lib/useIsPhone";
import ApprovalNeededCard from "./ApprovalNeededCard";
import ChatHeader from "./ChatHeader";
import ChatInput from "./ChatInput";
import { CHAT_SIZE, NEW_CHAT_SIZE } from "./chatSize";
import { ACTIVE_STATUSES, CHAT_COPY, FINAL_STATUSES, type ToolName } from "./constants";
import EmptyState from "./EmptyState";
import { useToolState } from "./hooks";
import MessageList from "./MessageList";
import PhoneChat from "./PhoneChat";
import { MAX_PHOTOS, photoData, readPhoto, type Photo } from "@/lib/photos";
import PinDialog from "./PinDialog";
import ToolsNeededCard from "./ToolsNeededCard";
import { cachedTurn } from "./turnCache";
import { useTaskStream } from "./useTaskStream";

/** A question asked on this page, from Send until another chat is opened. */
type Asked = {
  key: string;
  goal: string;
  photos?: readonly Photo[];
  /** null until the server answered */
  id: string | null;
  /** true once the page shows this run */
  open: boolean;
  previousIds: readonly string[];
  /** stays the same for every question of one chat, so nothing remounts */
  thread: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function ChatLayout() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const runParam = searchParams.get("run");
  const openRun = useRef(runParam);
  useEffect(() => {
    openRun.current = runParam;
  }, [runParam]);
  // "Try in chat" links (/new?connector=<id>) switch that connection on in the
  // "+" menu; the switch decides from then on.
  const connectorParam = searchParams.get("connector");
  useEffect(() => {
    if (connectorParam === null) return;
    if (UUID.test(connectorParam) && getEngine() === "ts") switchToConnector(connectorParam);
    router.replace(runParam ? `/new?run=${encodeURIComponent(runParam)}` : "/new");
  }, [connectorParam, router, runParam]);
  // known before the first question, so its own data needs no web search
  useEffect(() => void refreshConnectors(), []);
  const reducedMotion = useReducedMotion();
  const phone = useIsPhone();
  const [goal, setGoal] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const addPhotos = useCallback((files: readonly File[]) => {
    setSubmitError(null);
    for (const file of files.slice(0, MAX_PHOTOS)) {
      readPhoto(file).then(
        (photo) => setPhotos((all) => (all.length >= MAX_PHOTOS ? all : [...all, photo])),
        () => setSubmitError("This image could not be read. Try a JPG or PNG photo."),
      );
    }
  }, []);
  const [conversationGoal, setConversationGoal] = useState("");
  // a window of a connector writes the next message into the input; the user sends it
  useEffect(() => onProposedMessage(setGoal), []);
  const [submitting, setSubmitting] = useState(false);
  const [pendingToolsGoal, setPendingToolsGoal] = useState<string | null>(null);
  const [pendingTools, setPendingTools] = useState<ToolName[]>([]);
  const [toolsReady, setToolsReady] = useState<string | null>(null);
  const [pendingApprovalGoal, setPendingApprovalGoal] = useState<string | null>(
    null,
  );
  const [asked, setAsked] = useState<Asked | null>(null);
  if (asked !== null && !asked.open && asked.id !== null && asked.id === runParam) {
    setAsked({ ...asked, open: true });
  }
  const askedCount = useRef(0);
  // A question counts as asked just now until another chat or page is opened. Next.js keeps
  // a page that was left, hidden, and would write its reply again on the way back.
  if (asked !== null && asked.open && asked.id !== runParam) setAsked(null);
  const [visit, setVisit] = useState(0);
  useEffect(
    () => () => {
      askedCount.current += 1;
      setAsked(null);
      setVisit((number) => number + 1);
    },
    [],
  );
  const {
    tools,
    toggleTool,
    requireApproval,
    toggleApproval,
  } = useToolState();
  const deletedRef = useRef<(rows: DisplayTask[]) => void>(() => {});
  const shell = useShellData(useCallback((rows: DisplayTask[]) => deletedRef.current(rows), []));
  const { tasks, displayTasks, lockedTasks, refresh } = shell;
  // an old chat that is only opened had already ended: the list knows it
  const listed = useRef(tasks);
  useEffect(() => {
    listed.current = tasks;
  }, [tasks]);
  const handleFinished = useCallback(() => {
    const row = listed.current.find((item) => item.id === openRun.current);
    if (row !== undefined && FINAL_STATUSES.includes(row.status as (typeof FINAL_STATUSES)[number])) return;
    void refresh();
  }, [refresh]);
  const {
    task,
    readAt,
    error: pollingError,
    notFound: taskNotFound,
    locked: refused,
    loading: taskLoading,
    reconnecting,
    connectionLost,
    reconnect,
    memorySuggestions,
    team,
    subtasks,
    reviewState,
    approvals,
    pendingApproval,
    settleApproval,
    noteApproval,
    refreshTask,
  } = useTaskStream(runParam, handleFinished);
  // A locked chat is not on the page until its PIN was entered, and leaves it
  // again when that time is over: only the empty chat is behind the popup.
  const locks = useChatLocks();
  const closed =
    runParam !== null && locks.until === null && (refused || locks.ids.includes(runParam));
  const runId = closed ? null : runParam;
  useEffect(() => {
    if (refused) void loadChatLocks();
  }, [refused]);
  const currentConversation = tasks.find(t => t.id === runId)?.conversation_id;
  const activeHistoryTask = [...displayTasks, ...lockedTasks].find(t => t.id === runId ||
    (currentConversation && t.conversation_id === currentConversation)) ?? null;
  const live = asked !== null && asked.id !== null && asked.id === runId ? asked : null;
  const sending = asked !== null && !asked.open && live === null ? asked : null;
  const savedPreviousIds = currentConversation
    ? tasks.slice(tasks.findIndex(t => t.id === runId) + 1)
      .filter(t => t.conversation_id === currentConversation).reverse().map(t => t.id)
    : [];
  const previousIds = live?.previousIds ?? savedPreviousIds;
  const thread = (live ?? sending)?.thread ?? runId ?? "";
  // the panel beside the chat belongs to this chat
  useEffect(() => closeSidePanel, [thread]);
  const inChat = runId !== null || sending !== null;
  // A saved link opens the chat with everything asked after it was copied.
  const opened = useRef(runParam);
  useEffect(() => {
    if (opened.current === null || opened.current !== runId || currentConversation === undefined) return;
    opened.current = null;
    const newest = tasks.find((row) => row.conversation_id === currentConversation);
    if (newest !== undefined && newest.id !== runId) {
      router.replace(`/new?run=${encodeURIComponent(newest.id)}`);
    }
  }, [currentConversation, router, runId, tasks]);
  const activeTask = useMemo<DisplayTask | null>(() => {
    if (activeHistoryTask) return activeHistoryTask;
    if (!runId || !task) return null;
    return {
      id: task.id,
      conversation_id: task.conversation_id,
      goal: task.title || task.goal,
      status: task.status,
      created_at: task.created_at,
      pinned: false,
    };
  }, [activeHistoryTask, runId, task]);
  const connector = loadedConnector([
    ...(runId !== null && task?.id === runId ? (task.tool_calls ?? []) : []),
    ...previousIds.flatMap((id) => cachedTurn(id)?.tool_calls ?? []),
  ]);
  const activeTitle =
    activeTask?.goal ||
    conversationGoal ||
    sending?.goal ||
    // empty: the header shows a skeleton until the name is known
    (runId !== null && taskLoading ? "" : CHAT_COPY.newTask);
  const handleDecideApproval = useCallback(
    async (
      approvalId: string,
      decision: ApprovalDecision,
    ): Promise<ApprovalDecisionResponse> => {
      const response = await decideApproval(approvalId, decision);
      const result = response.decision ?? response.status ?? "";
      const status =
        result === "approved"
          ? "approved"
          : result === "changes_requested"
            ? "changes_requested"
            : result === "expired"
              ? "expired"
              : "rejected";
      // settle locally right away; approval_decided or the next detail
      // fetch keeps the same state afterwards
      settleApproval(approvalId, status, response.message ?? null);
      if (status === "expired") refreshTask();
      return response;
    },
    [refreshTask, settleApproval],
  );
  const running =
    task !== null &&
    ACTIVE_STATUSES.includes(task.status as (typeof ACTIVE_STATUSES)[number]);
  const busy = submitting || running || (runId !== null && taskLoading);
  const pending =
    pollingError === null &&
    (submitting ||
      running ||
      (live !== null && taskLoading));

  const startTask = useCallback(
    async (rawGoal: string, sent: readonly Photo[] = []) => {
      const cleanGoal = rawGoal.trim();
      if (!cleanGoal || busy) return;
      setGoal("");
      if (sent.length > 0) setPhotos([]);
      setSubmitting(true);
      setSubmitError(null);
      setPendingToolsGoal(null);
      setPendingTools([]);
      setPendingApprovalGoal(null);
      askedCount.current += 1;
      const number = askedCount.current;
      const question: Asked = {
        key: `asked-${number}`,
        goal: cleanGoal,
        ...(sent.length > 0 ? { photos: sent } : {}),
        id: null,
        open: false,
        previousIds: runId ? [...previousIds, runId] : [],
        thread: thread || `asked-${number}`,
      };
      setAsked(question);
      try {
        const { id } = await createTask({
          goal: cleanGoal,
          ...(runId ? { parent_task_id: runId } : {}),
          ...(getEngine() === "ts" && getDisabledConnectors().length > 0
            ? { disabled_connector_ids: [...getDisabledConnectors()] }
            : {}),
          tools,
          require_approval: requireApproval,
          ...(getEngine() === "ts" ? aiSent("chat") : {}),
          ...(sent.length > 0 ? { images: sent.map((photo) => ({ name: photo.name, data: photoData(photo.url) })) } : {}),
        });
        void refresh();
        // another chat was opened in the meantime: this one waits in the list
        if (askedCount.current !== number) return;
        setAsked({ ...question, id });
        setConversationGoal(cleanGoal);
        openChatAt(router, `/new?run=${encodeURIComponent(id)}`);
      } catch (reason) {
        if (askedCount.current === number) setAsked(null);
        setGoal((draft) => draft || cleanGoal);
        if (sent.length > 0) setPhotos((draft) => (draft.length > 0 ? draft : [...sent]));
        setSubmitError(friendlyErrorMessage(reason));
      } finally {
        setSubmitting(false);
      }
    },
    [busy, previousIds, requireApproval, router, refresh, thread, tools, runId],
  );

  const handleStartGoal = useCallback(
    (rawGoal: string) => {
      const cleanGoal = rawGoal.trim();
      if (
        !cleanGoal ||
        busy ||
        pendingToolsGoal !== null ||
        pendingApprovalGoal !== null
      ) {
        return;
      }

      // "yeh dekho" about a photo is no wish for a web search
      const aboutPhoto = photos.length > 0 && !/search|internet|web|online/i.test(cleanGoal);
      const neededTools = getRequiredTools(cleanGoal, connectorsOn()).filter((tool) => !(aboutPhoto && tool === "Web search"));
      const missingTools = neededTools.filter((tool) => !tools.includes(tool));

      if (missingTools.length > 0) {
        setGoal("");
        setPendingToolsGoal(cleanGoal);
        setPendingTools(neededTools);
        setPendingApprovalGoal(null);
        return;
      }

      if (neededTools.includes(CHAT_COPY.email.name) && !requireApproval) {
        setGoal("");
        setPendingApprovalGoal(cleanGoal);
        setPendingToolsGoal(null);
        setPendingTools([]);
        return;
      }

      void startTask(cleanGoal, photos);
    },
    [
      photos,
      busy,
      pendingToolsGoal,
      pendingApprovalGoal,
      requireApproval,
      startTask,
      tools,
    ],
  );

  const leaveQuestion = useCallback(() => {
    askedCount.current += 1;
    setAsked(null);
  }, []);

  const handleNewTask = useCallback(() => {
    setGoal("");
    setPhotos([]);
    setConversationGoal("");
    leaveQuestion();
    setSubmitError(null);
    setPendingToolsGoal(null);
    setPendingTools([]);
    setPendingApprovalGoal(null);
    openChatAt(router, "/new");
  }, [leaveQuestion, router]);

  // deleting the open chat goes back to an empty one
  useEffect(() => {
    deletedRef.current = (rows) => {
      const open = (row: DisplayTask) =>
        row.id === runId ||
        (currentConversation !== undefined && row.conversation_id === currentConversation);
      if (runId !== null && rows.some(open)) handleNewTask();
    };
  }, [currentConversation, handleNewTask, runId]);

  const handleSelectTask = useCallback(
    (selected: DisplayTask) => {
      setGoal("");
      setPhotos([]);
      setConversationGoal(selected.lastQuestion ?? selected.goal);
    leaveQuestion();
      setSubmitError(null);
      setPendingToolsGoal(null);
      setPendingTools([]);
      setPendingApprovalGoal(null);
      openChatAt(router, `/new?run=${encodeURIComponent(selected.id)}`);
    },
    [leaveQuestion, router],
  );

  const handleContinuePendingTools = useCallback(() => {
    if (!pendingToolsGoal) return;

    const neededTools = getRequiredTools(pendingToolsGoal, connectorsOn());
    if (neededTools.includes(CHAT_COPY.email.name) && !requireApproval) {
      setPendingApprovalGoal(pendingToolsGoal);
      setPendingToolsGoal(null);
      setPendingTools([]);
      return;
    }

    setToolsReady(
      pendingTools.length
        ? `${CHAT_COPY.toolsReady}: ${pendingTools.join(", ")}`
        : CHAT_COPY.toolsReady,
    );
    void startTask(pendingToolsGoal, photos).finally(() => setToolsReady(null));
  }, [pendingToolsGoal, pendingTools, requireApproval, startTask, photos]);

  const handleCancelPendingTools = useCallback(() => {
    setGoal(pendingToolsGoal ?? "");
    setPendingToolsGoal(null);
    setPendingTools([]);
  }, [pendingToolsGoal]);

  const handleContinuePendingApproval = useCallback(() => {
    if (!pendingApprovalGoal) return;
    void startTask(pendingApprovalGoal, photos);
  }, [pendingApprovalGoal, startTask, photos]);

  const handleCancelPendingApproval = useCallback(() => {
    setGoal(pendingApprovalGoal ?? "");
    setPendingApprovalGoal(null);
  }, [pendingApprovalGoal]);

  const retryGoal = task?.goal || conversationGoal;

  const input = (
    <ChatInput
      goal={goal}
      onGoalChange={setGoal}
      tools={tools}
      onToggleTool={toggleTool}
      requireApproval={requireApproval}
      onToggleApproval={toggleApproval}
      onSubmit={() => handleStartGoal(goal.trim() || (photos.length > 0 ? CHAT_COPY.photoOnly : ""))}
      photos={photos}
      {...(getEngine() === "ts" ? { onAddPhotos: addPhotos, chooseAi: true } : {})}
      onRemovePhoto={(index) => setPhotos((all) => all.filter((_, at) => at !== index))}
      busy={busy}
      locked={pendingToolsGoal !== null || pendingApprovalGoal !== null}
      mode={inChat ? "chat" : "home"}
      phone={phone}
    />
  );
  const questionCards = (pendingToolsGoal || pendingApprovalGoal) && (
    <>
      {pendingToolsGoal && (
        <ToolsNeededCard
          neededTools={pendingTools}
          tools={tools}
          requireApproval={requireApproval}
          onToggleTool={toggleTool}
          onToggleApproval={toggleApproval}
          onContinue={handleContinuePendingTools}
          onCancel={handleCancelPendingTools}
        />
      )}
      {pendingApprovalGoal && (
        <ApprovalNeededCard
          requireApproval={requireApproval}
          onToggleApproval={toggleApproval}
          onContinue={handleContinuePendingApproval}
          onCancel={handleCancelPendingApproval}
        />
      )}
    </>
  );
  const inputError = submitError && (
    <p role="alert" className="mt-2 text-[13px] text-bad">
      {submitError}
    </p>
  );
  const messages = (
    <MessageList
      key={`${thread} ${visit}`}
      previousIds={previousIds}
      current={
        runId === null
          ? null
          : {
              key: live?.key ?? runId,
              goal: task?.id === runId ? task.goal : conversationGoal,
              ...(live?.photos ? { photos: live.photos } : {}),
              live: live !== null,
              data: {
                task,
                readAt,
                loading: taskLoading,
                reconnecting,
                connectionLost,
                taskNotFound,
                team,
                subtasks,
                reviewState,
                pendingApproval,
                approvals,
                memorySuggestions,
              },
            }
      }
      // a new chat never showed this note, only a question in an open chat
      sending={sending && { ...sending, note: runId === null ? null : toolsReady }}
      actions={{
        onNewTask: handleNewTask,
        onReconnect: reconnect,
        ...(retryGoal ? { onRetry: () => void startTask(retryGoal) } : {}),
        onDecideApproval: handleDecideApproval,
        onRefreshApproval: refreshTask,
        onApprovalNotice: noteApproval,
      }}
    >
      {questionCards}
    </MessageList>
  );
  // the input glides between the middle of an empty chat and the bottom
  const inputMotion = {
    layout: "position" as const,
    layoutId: "chat-input",
    transition: { duration: reducedMotion ? 0.01 : 0.5, ease: EASE_OUT },
  };
  const fadeIn = {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: reducedMotion ? 0.01 : 0.28, ease: EASE_OUT },
  };

  return (
    <AppShell
      data={shell}
      activeId={activeHistoryTask?.id ?? runId}
      isNew={runId === null}
      pending={pending}
      onNewTask={handleNewTask}
      onSelectTask={handleSelectTask}
    >
      {phone ? (
        <PhoneChat
          inChat={inChat}
          live={live !== null || sending !== null}
          title={activeTitle}
          connector={connector}
          task={activeTask}
          onNewTask={handleNewTask}
          onPin={() => activeTask && shell.actions.pin(activeTask)}
          onRename={() => activeTask && shell.actions.rename(activeTask)}
          onDelete={() => activeTask && shell.actions.remove([activeTask])}
          onShare={() => activeTask && shell.actions.share(activeTask)}
          onLock={() => activeTask && shell.actions.lock(activeTask)}
          messages={messages}
          footer={
            <>
              {!inChat && questionCards}
              {input}
              {inputError}
            </>
          }
        />
      ) : (
      <LayoutGroup>
        {inChat ? (
          <motion.div key="conversation" {...fadeIn} className="flex min-h-0 flex-1 flex-col">
            <ChatHeader
              title={activeTitle}
              task={activeTask}
              onPin={() => activeTask && shell.actions.pin(activeTask)}
              onRename={() => activeTask && shell.actions.rename(activeTask)}
              onDelete={() => activeTask && shell.actions.remove([activeTask])}
              onShare={() => activeTask && shell.actions.share(activeTask)}
              onLock={() => activeTask && shell.actions.lock(activeTask)}
            />
            {messages}
            <div className={`shrink-0 px-4 pb-[max(20px,env(safe-area-inset-bottom))] sm:px-6 ${CHAT_SIZE.inputSide}`}>
              <motion.div {...inputMotion} className={`mx-auto w-full ${CHAT_SIZE.input}`}>
                {input}
                {inputError}
              </motion.div>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="empty"
            {...fadeIn}
            className="chat-scrollbar flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 pb-6 sm:px-6"
          >
            <div className="shrink-0 pt-[max(24px,calc((100dvh-342px)*0.4011))]">
              <EmptyState />
            </div>
            {/* as wide as in a chat, so it only moves down */}
            <motion.div {...inputMotion} className={`relative z-10 mt-9 w-full ${CHAT_SIZE.input}`}>
              <div className={`mx-auto w-full ${NEW_CHAT_SIZE.input}`}>
              {questionCards}
              {input}
              {inputError}
              </div>
            </motion.div>
          </motion.div>
        )}
      </LayoutGroup>
      )}
      <PinDialog
        request={
          closed
            ? {
                kind: "open",
                onPin: async (pin) => {
                  await openLockedChats(pin);
                  await loadChatLocks();
                  reconnect();
                },
              }
            : null
        }
        onClose={handleNewTask}
      />
    </AppShell>
  );
}
