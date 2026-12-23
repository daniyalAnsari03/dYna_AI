"use client";

import { useCallback, useState, type ReactNode } from "react";
import { hideConversations } from "@/lib/api";
import {
  expandLockedChats,
  loadChatLocks,
  lockChat,
  openLockedChats,
  setNewPin,
  unlockChat,
  useChatLocks,
} from "@/lib/chatLocks";
import { isApiError } from "@/lib/errors";
import { renameTask, toggleTaskPin, type DisplayTask } from "@/lib/taskPreferences";
import PinDialog, { type PinRequest } from "./PinDialog";
import ShareDialog from "./ShareDialog";
import TaskActionDialog, { type TaskDialogState } from "./TaskActionDialog";
import { forgetTurns } from "./turnCache";

export type TaskActions = {
  pin: (task: DisplayTask) => void;
  rename: (task: DisplayTask) => void;
  remove: (tasks: DisplayTask[]) => void;
  share: (task: DisplayTask) => void;
  /** Lock, or Unlock for a locked chat */
  lock: (task: DisplayTask) => void;
  /** the row "Locked chats": asks for the PIN, or folds the list */
  openLocked: () => void;
  dialog: ReactNode;
};

/** Everything the menu of a chat does, with its popups. */
export function useTaskActions({
  refresh,
  onDeleted,
}: {
  refresh: () => Promise<void>;
  /** deleted or locked: the open chat leaves the page */
  onDeleted?: (rows: DisplayTask[]) => void;
}): TaskActions {
  const [state, setState] = useState<TaskDialogState>(null);
  const [shared, setShared] = useState<DisplayTask | null>(null);
  const [pinRequest, setPinRequest] = useState<PinRequest | null>(null);
  const [newPinLater, setNewPinLater] = useState(false);
  const locks = useChatLocks();
  const close = useCallback(() => setState(null), []);
  if (newPinLater && !locks.maySetNewPin) setNewPinLater(false);

  const pin = useCallback((task: DisplayTask) => toggleTaskPin(task.rootId ?? task.id), []);
  const rename = useCallback(
    (task: DisplayTask) =>
      setState({ kind: "rename", taskId: task.rootId ?? task.id, name: task.goal }),
    [],
  );
  const remove = useCallback((selection: DisplayTask[]) => {
    if (!selection.length) return;
    setState({
      kind: "delete",
      taskId: selection[0].id,
      selection,
      name:
        selection.length === 1
          ? selection[0].goal.slice(0, 100)
          : `${selection.length} selected chats`,
    });
  }, []);

  const confirmDelete = async () => {
    const rows = state?.selection ?? [];
    const ids = rows
      .map((task) => task.conversation_id)
      .filter((id): id is string => !!id);
    if (!ids.length || ids.length !== rows.length) throw new Error("Chat migration required");
    await hideConversations(ids);
    setState(null);
    onDeleted?.(rows);
    await refresh();
  };

  const askPin = (after: () => Promise<void> | void) =>
    setPinRequest({
      kind: "open",
      onPin: async (value) => {
        await openLockedChats(value);
        await after();
        setPinRequest(null);
      },
    });

  const lock = (task: DisplayTask) => {
    const conversation = task.conversation_id;
    if (conversation === undefined) return;
    if (task.locked) {
      const open = async () => {
        await unlockChat(conversation);
        await refresh();
      };
      void open().catch((reason: unknown) => {
        if (isApiError(reason) && reason.status === 423) askPin(open);
        else setState({ kind: "problem", taskId: task.id, name: "Could not unlock this chat." });
      });
      return;
    }
    const finish = async (value?: string) => {
      await lockChat(conversation, value);
      setPinRequest(null);
      forgetTurns();
      onDeleted?.([task]);
      await refresh();
    };
    const create = () => setPinRequest({ kind: "create", onPin: finish });
    if (!locks.hasPin) {
      create();
      return;
    }
    void finish().catch((reason: unknown) => {
      if (isApiError(reason) && reason.code === "pin_needed") create();
      else setState({ kind: "problem", taskId: task.id, name: "Could not lock this chat." });
    });
  };

  const openLocked = () => {
    if (locks.until !== null) {
      expandLockedChats(!locks.expanded);
      return;
    }
    askPin(async () => {
      await loadChatLocks();
      expandLockedChats(true);
    });
  };

  // signed in again after "Forgot PIN?": the new PIN is asked at once
  const reset: PinRequest | null =
    locks.maySetNewPin && !newPinLater && pinRequest === null
      ? {
          kind: "reset",
          onPin: async (value) => {
            await setNewPin(value);
            await loadChatLocks();
          },
        }
      : null;

  return {
    pin,
    rename,
    remove,
    share: setShared,
    lock,
    openLocked,
    dialog: (
      <>
        <TaskActionDialog
          dialog={state}
          onClose={close}
          onRename={(id, name) => {
            renameTask(id, name);
            setState(null);
          }}
          onDelete={confirmDelete}
        />
        <ShareDialog task={shared} onClose={() => setShared(null)} />
        <PinDialog
          request={pinRequest ?? reset}
          onClose={() => {
            if (pinRequest === null) setNewPinLater(true);
            setPinRequest(null);
          }}
        />
      </>
    ),
  };
}
