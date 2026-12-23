"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/ui/Modal";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { createShareLink, deleteShareLink, getShareLink, lockErrorMessage } from "@/lib/chatLocks";
import type { DisplayTask } from "@/lib/taskPreferences";
import { CHAT_COPY } from "./constants";

/** The box of the four small popups of the chat menu (3-chat-menu/2-popups). */
export const POPUP = "flex min-h-[264px] w-full max-w-[430px] flex-col rounded-[18px] p-[26px]";

export default function ShareDialog({ task, onClose }: { task: DisplayTask | null; onClose: () => void }) {
  return (
    <Modal open={task !== null} onClose={onClose} labelledBy="share-title" className={POPUP}>
      {task !== null && <ShareForm task={task} onClose={onClose} />}
    </Modal>
  );
}

function ShareForm({ task, onClose }: { task: DisplayTask; onClose: () => void }) {
  const conversation = task.conversation_id ?? "";
  /** undefined until the server said whether there is a link */
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getShareLink(conversation)
      .then((answer) => active && setToken(answer.token))
      .catch((reason) => {
        if (!active) return;
        setToken(null);
        setError(lockErrorMessage(reason));
      });
    return () => {
      active = false;
    };
  }, [conversation]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (reason) {
      setError(lockErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const link = token ? `${window.location.origin}/share/${token}` : "";
  return (
    <>
      <h2 id="share-title" className="text-[18px] font-semibold">
        Share chat
      </h2>
      {token === undefined ? (
        <DelayedSkeleton>
          <div className="mt-4 flex flex-col gap-2.5">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-[70%]" />
          </div>
        </DelayedSkeleton>
      ) : (
        <p className="mt-3 text-[14px] leading-[1.6] text-text-secondary">
          {token === null
            ? "Anyone with the link can read this chat, including your database data shown in it. New messages are not added."
            : "Anyone with the link can read this chat."}
        </p>
      )}
      {token && (
        <input
          readOnly
          aria-label="Link"
          value={link}
          onFocus={(event) => event.target.select()}
          className="mt-4 h-11 w-full text-ellipsis rounded-[10px] border border-input-line bg-input px-3.5 text-[14px] text-row-text outline-none focus:border-outline"
        />
      )}
      {error && (
        <p role="alert" className="mt-3 text-[13px] text-bad">
          {error}
        </p>
      )}
      <div className="mt-auto flex items-center justify-end gap-2 pt-[22px]">
        {token ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await deleteShareLink(conversation);
                  setToken(null);
                })
              }
              className="ui-ghost mr-auto !text-bad"
            >
              Delete link
            </button>
            <button type="button" onClick={onClose} className="ui-ghost">
              Done
            </button>
            <button
              type="button"
              onClick={() =>
                void run(async () => {
                  await navigator.clipboard.writeText(link);
                  setCopied(true);
                })
              }
              className="ui-btn"
            >
              <span role={copied ? "status" : undefined}>{copied ? CHAT_COPY.copied : CHAT_COPY.copyLink}</span>
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onClose} className="ui-ghost">
              {CHAT_COPY.cancel}
            </button>
            <button
              type="button"
              disabled={busy || token === undefined || conversation === ""}
              onClick={() =>
                void run(async () => setToken((await createShareLink(conversation, task.goal)).token))
              }
              className="ui-btn"
            >
              Create link
            </button>
          </>
        )}
      </div>
    </>
  );
}
