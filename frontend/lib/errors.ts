export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    /** the whole answer of the server, for errors that carry details */
    readonly body?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NetworkError";
  }
}

export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimeoutError";
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export const taskNotFoundMessage =
  "Task not found. It may have been deleted.";

function isAbort(error: unknown): boolean {
  return (
    error instanceof DOMException && error.name === "AbortError"
  );
}

export function friendlyErrorMessage(error: unknown): string {
  if (error instanceof NetworkError) {
    return "Could not reach the server. Check your connection and try again.";
  }
  if (error instanceof TimeoutError || isAbort(error)) {
    return "The request took too long. Please try again.";
  }
  if (error instanceof ApiError) {
    if (error.status === 429) {
      return "The server is busy right now. Please wait a moment and try again.";
    }
    if (error.status === 404) {
      return "That item could not be found. It may have been deleted.";
    }
    if (error.status >= 500) {
      return "The server had a problem. Please try again later.";
    }
    return "Something went wrong. Please try again.";
  }
  return "Something went wrong. Please try again.";
}
