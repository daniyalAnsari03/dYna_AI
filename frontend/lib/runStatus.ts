import { CHAT_COPY } from "@/components/chat/constants";
import { reviewSummary } from "@/lib/reviewState";
import { subtaskViews } from "@/lib/teamState";
import type {
  PendingApproval,
  ReviewState,
  TaskDetail,
  TeamState,
} from "@/lib/types";

export type RunStatusPhase = "running" | "waiting_approval" | "done" | "failed";

export type RunStatus = {
  phase: RunStatusPhase;
  text: string;
  tone: "muted" | "danger";
  showMark: boolean;
  reviewFailed: boolean;
};

export type RunStatusInput = {
  task: Pick<TaskDetail, "status" | "error_message"> | null;
  team: TeamState["team"];
  subtasks: TeamState["subtasks"];
  reviewState: ReviewState;
  pendingApproval: PendingApproval | null;
};

export function deriveRunStatus({
  task,
  team,
  subtasks,
  reviewState,
  pendingApproval,
}: RunStatusInput): RunStatus {
  const status = task?.status ?? "running";

  if (status === "failed") {
    return {
      phase: "failed",
      text: `Failed: ${task?.error_message ?? CHAT_COPY.failed}`,
      tone: "danger",
      showMark: false,
      reviewFailed: false,
    };
  }

  if (pendingApproval !== null || status === "waiting_approval") {
    return {
      phase: "waiting_approval",
      text: "Waiting for your approval",
      tone: "muted",
      showMark: false,
      reviewFailed: false,
    };
  }

  if (status === "completed") {
    const hasTeamData = team !== null || subtasks.length > 0;
    const finalReview = reviewState.attempts.reduce<
      ReviewState["attempts"][number] | null
    >(
      (latest, attempt) =>
        latest === null || attempt.attempt > latest.attempt ? attempt : latest,
      null,
    );
    const hasReviewResult = finalReview !== null && finalReview.status !== null;
    const reviewFailed = reviewSummary(reviewState).failed;
    const parts: string[] = [];

    if (hasTeamData) {
      const count = team?.members.length ?? 0;
      if (count) parts.push(`${count} agent${count === 1 ? "" : "s"}`);
      parts.push(`${subtasks.length} subtask${subtasks.length === 1 ? "" : "s"}`);
      const failedCount = subtasks.filter((row) => row.status === "failed").length;
      if (failedCount > 0) parts.push(`${failedCount} failed`);
    } else {
      parts.push("Completed");
    }

    if (hasReviewResult) {
      parts.push(reviewFailed ? "Review note" : "Quality review passed");
    }

    return {
      phase: "done",
      text: parts.join(" · "),
      tone: "muted",
      showMark: false,
      reviewFailed,
    };
  }

  if (reviewState.runningAttempt !== null) {
    return {
      phase: "running",
      text: "Checking the answer",
      tone: "muted",
      showMark: true,
      reviewFailed: false,
    };
  }

  const state: TeamState = { team, subtasks };
  const rows = subtaskViews(state);
  const working = rows.filter((row) => row.status === "working");
  if (working.length > 0) {
    const first = working[0];
    const more = working.length - 1;
    const text = first.title;
    return {
      phase: "running",
      text: more > 0 ? `${text} (+${more} more)` : text,
      tone: "muted",
      showMark: true,
      reviewFailed: false,
    };
  }

  if (team !== null || subtasks.length > 0) {
    const doneCount = subtasks.filter((row) => row.status === "done").length;
    return {
      phase: "running",
      text:
        doneCount > 0
          ? "Putting the answer together"
          : "Planning the work",
      tone: "muted",
      showMark: true,
      reviewFailed: false,
    };
  }

  return {
    phase: "running",
    text: "Thinking",
    tone: "muted",
    showMark: true,
    reviewFailed: false,
  };
}
