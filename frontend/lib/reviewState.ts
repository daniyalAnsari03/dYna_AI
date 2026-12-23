import type {
  ReviewAttemptView,
  ReviewCheck,
  ReviewCheckStatus,
  ReviewState,
  ReviewStatus,
  TaskDetail,
} from "./types";

export const EMPTY_REVIEW_STATE: ReviewState = {
  attempts: [],
  runningAttempt: null,
};

export const REVIEW_NOTE = "Some checks could not be verified.";
export const REVIEW_NOTE_MAX_CHARS = 140;

export function plainReviewReason(value: string): string {
  const text = String(value ?? "")
    .replace(/[*_`>#]+/g, " ")
    .replace(/\s*\|\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= REVIEW_NOTE_MAX_CHARS) {
    return text;
  }
  return `${text.slice(0, REVIEW_NOTE_MAX_CHARS - 1)}…`;
}

export function failedReviewReason(state: ReviewState): string {
  const latestFailed = state.attempts
    .filter((attempt) => attempt.status === "failed")
    .reduce<ReviewAttemptView | null>(
      (latest, attempt) =>
        latest === null || attempt.attempt > latest.attempt ? attempt : latest,
      null,
    );
  if (latestFailed === null) {
    return "";
  }
  const feedbackReason =
    (latestFailed.feedback ?? "")
      .split("|")
      .map((part) => part.trim())
      .find((part) => part.length > 0) ?? "";
  const failedCheck = latestFailed.checks.find(
    (check) => check.status === "failed",
  );
  const checkReason =
    failedCheck === undefined
      ? ""
      : `${failedCheck.label}: ${failedCheck.detail}`.trim();
  return plainReviewReason(feedbackReason || checkReason);
}

export type ReviewEventName =
  | "review_started"
  | "review_check_finished"
  | "review_done";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function asReviewStatus(value: unknown): ReviewStatus | null {
  return value === "passed" || value === "failed" ? value : null;
}

function asCheckStatus(value: unknown): ReviewCheckStatus | null {
  return value === "passed" || value === "failed" || value === "skipped"
    ? value
    : null;
}

function normalizeCheck(value: unknown): ReviewCheck | null {
  if (!isRecord(value)) return null;
  const id = asString(value.id);
  const status = asCheckStatus(value.status);
  if (id === "" || status === null) return null;
  return {
    id,
    label: asString(value.label),
    status,
    detail: asString(value.detail),
  };
}

function normalizeAttempt(value: unknown): ReviewAttemptView | null {
  if (!isRecord(value)) return null;
  const attempt = asNumber(value.attempt);
  const status = asReviewStatus(value.status);
  if (attempt <= 0 || status === null) return null;
  const checks = Array.isArray(value.checks)
    ? value.checks
        .map(normalizeCheck)
        .filter((check): check is ReviewCheck => check !== null)
    : [];
  return {
    attempt,
    status,
    checks,
    feedback: asNullableString(value.feedback),
    revision_requested: value.revision_requested === true,
    created_at: asString(value.created_at),
  };
}

export function reviewStateFromDetail(detail: TaskDetail): ReviewState {
  const source: unknown[] = Array.isArray(detail.reviews) ? detail.reviews : [];
  const attempts = source
    .map(normalizeAttempt)
    .filter((row): row is ReviewAttemptView => row !== null)
    .sort((left, right) => left.attempt - right.attempt);
  return { attempts, runningAttempt: null };
}

export function mergeReviewState(
  current: ReviewState,
  detail: TaskDetail,
): ReviewState {
  const authoritative = reviewStateFromDetail(detail);
  const attempts = [...authoritative.attempts];
  for (const live of current.attempts) {
    if (!attempts.some((row) => row.attempt === live.attempt)) {
      attempts.push(live);
    }
  }
  attempts.sort((left, right) => left.attempt - right.attempt);
  return { attempts, runningAttempt: current.runningAttempt };
}

function upsertCheck(
  checks: ReviewCheck[],
  incoming: ReviewCheck,
): ReviewCheck[] {
  const index = checks.findIndex((check) => check.id === incoming.id);
  if (index < 0) return [...checks, incoming];
  const existing = checks[index];
  const next = [...checks];
  next[index] = {
    ...incoming,
    label: incoming.label || existing.label,
    detail: incoming.detail || existing.detail,
  };
  return next;
}

function blankAttempt(attempt: number): ReviewAttemptView {
  return {
    attempt,
    status: null,
    checks: [],
    feedback: null,
    revision_requested: false,
    created_at: "",
  };
}

function upsertAttempt(
  attempts: ReviewAttemptView[],
  incoming: ReviewAttemptView,
): ReviewAttemptView[] {
  const index = attempts.findIndex((row) => row.attempt === incoming.attempt);
  if (index < 0) return [...attempts, incoming];
  const existing = attempts[index];
  const next = [...attempts];
  next[index] = {
    ...incoming,
    status: incoming.status ?? existing.status,
    checks: incoming.checks.length > 0 ? incoming.checks : existing.checks,
    feedback: incoming.feedback ?? existing.feedback,
    revision_requested: incoming.revision_requested,
    created_at: incoming.created_at || existing.created_at,
  };
  return next;
}

export function applyReviewEvent(
  state: ReviewState,
  name: ReviewEventName,
  data: unknown,
): ReviewState {
  if (!isRecord(data)) return state;
  const attempt = asNumber(data.attempt);
  if (attempt <= 0) return state;

  if (name === "review_started") {
    const existing = state.attempts.find((row) => row.attempt === attempt);
    return {
      runningAttempt: attempt,
      attempts: upsertAttempt(state.attempts, {
        ...blankAttempt(attempt),
        ...(existing ?? {}),
      }),
    };
  }

  const current =
    state.attempts.find((row) => row.attempt === attempt) ?? blankAttempt(attempt);

  if (name === "review_check_finished") {
    const id = asString(data.id);
    const status = asCheckStatus(data.status);
    if (id === "" || status === null) return state;
    const check: ReviewCheck = {
      id,
      label: asString(data.label),
      status,
      detail: "",
    };
    return {
      ...state,
      attempts: upsertAttempt(state.attempts, {
        ...current,
        checks: upsertCheck(current.checks, check),
      }),
    };
  }

  const status = asReviewStatus(data.status);
  if (status === null) return state;
  const revisionRequested =
    typeof data.revision_requested === "boolean"
      ? data.revision_requested
      : current.revision_requested;
  return {
    runningAttempt: state.runningAttempt === attempt ? null : state.runningAttempt,
    attempts: upsertAttempt(state.attempts, {
      ...current,
      status,
      revision_requested: revisionRequested,
    }),
  };
}

export function reviewSummary(state: ReviewState): {
  label: string;
  failed: boolean;
} {
  if (state.attempts.length === 0) {
    return { label: "Quality review", failed: false };
  }
  const final = state.attempts.reduce((left, right) =>
    right.attempt > left.attempt ? right : left,
  );
  if (final.status === null) {
    return { label: "Quality review", failed: false };
  }
  if (final.status === "passed") {
    return { label: "Quality review: passed", failed: false };
  }
  const count = state.attempts.length;
  return {
    label: `Quality review: failed after ${count} ${count === 1 ? "attempt" : "attempts"}`,
    failed: true,
  };
}
