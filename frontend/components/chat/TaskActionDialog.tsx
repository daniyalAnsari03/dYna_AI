"use client";

import { useState, type FormEvent } from "react";
import Modal from "@/components/ui/Modal";
import type { DisplayTask } from "@/lib/taskPreferences";
import { CHAT_COPY } from "./constants";

export type TaskDialogState = {
  /** problem: `name` says what did not work */
  kind: "rename" | "delete" | "problem";
  taskId: string;
  selection?: DisplayTask[];
  name: string;
} | null;

type TaskActionDialogProps = {
  dialog: TaskDialogState;
  onClose: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => Promise<void>;
};

export default function TaskActionDialog({
  dialog,
  onClose,
  onRename,
  onDelete,
}: TaskActionDialogProps) {
  return (
    <Modal
      open={dialog !== null}
      onClose={onClose}
      labelledBy="task-dialog-title"
      initialFocus="[data-autofocus]"
      className="w-full max-w-[430px] rounded-[18px] p-[26px]"
    >
      {dialog?.kind === "rename" ? (
        <RenameForm dialog={dialog} onClose={onClose} onRename={onRename} />
      ) : dialog?.kind === "delete" ? (
        <DeleteForm dialog={dialog} onClose={onClose} onDelete={onDelete} />
      ) : dialog?.kind === "problem" ? (
        <div>
          <h2 id="task-dialog-title" className="text-[18px] font-semibold">
            {dialog.name}
          </h2>
          <p role="alert" className="mt-3 text-[14px] leading-relaxed text-text-secondary">
            Something went wrong. Please try again.
          </p>
          <div className="mt-[22px] flex justify-end">
            <button type="button" data-autofocus onClick={onClose} className="ui-btn">
              Done
            </button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

function RenameForm({
  dialog,
  onClose,
  onRename,
}: {
  dialog: NonNullable<TaskDialogState>;
  onClose: () => void;
  onRename: (id: string, name: string) => void;
}) {
  const [name, setName] = useState(dialog.name);
  const [error, setError] = useState("");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError(CHAT_COPY.taskNameRequired);
      return;
    }
    onRename(dialog.taskId, trimmed);
  };

  return (
    <form onSubmit={submit} noValidate>
      <h2 id="task-dialog-title" className="text-[18px] font-semibold">
        {CHAT_COPY.renameTaskTitle}
      </h2>
      <label className="mt-4 block">
        <span className="sr-only">{CHAT_COPY.taskNameLabel}</span>
        <input
          data-autofocus
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (error) setError("");
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "task-dialog-error" : undefined}
          className="ui-field"
        />
      </label>
      {error && (
        <p id="task-dialog-error" role="alert" className="mt-2 text-[13px] text-bad">
          {error}
        </p>
      )}
      <div className="mt-[22px] flex justify-end gap-2">
        <button type="button" onClick={onClose} className="ui-ghost">
          {CHAT_COPY.cancel}
        </button>
        <button type="submit" className="ui-btn">
          {CHAT_COPY.save}
        </button>
      </div>
    </form>
  );
}

function DeleteForm({
  dialog,
  onClose,
  onDelete,
}: {
  dialog: NonNullable<TaskDialogState>;
  onClose: () => void;
  onDelete: (id: string) => Promise<void>;
}) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const confirm = async () => {
    setSaving(true);
    setError("");
    try {
      await onDelete(dialog.taskId);
    } catch {
      setError("Could not delete chats. Please refresh and try again.");
      setSaving(false);
    }
  };

  return (
    <div>
      <h2 id="task-dialog-title" className="text-[18px] font-semibold">
        {dialog.selection && dialog.selection.length > 1
          ? `Delete ${dialog.selection.length} chats?`
          : "Delete this chat?"}
      </h2>
      <p className="mt-3 text-[14px] leading-relaxed text-text-secondary">
        <span className="font-medium text-text">{dialog.name}</span> will be removed from history,
        including all follow-ups. Files are retained.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-[13px] text-bad">
          {error}
        </p>
      )}
      <div className="mt-[22px] flex justify-end gap-2">
        <button type="button" data-autofocus onClick={onClose} className="ui-ghost">
          {CHAT_COPY.cancel}
        </button>
        <button type="button" disabled={saving} onClick={() => void confirm()} className="ui-btn">
          {CHAT_COPY.delete}
        </button>
      </div>
    </div>
  );
}
