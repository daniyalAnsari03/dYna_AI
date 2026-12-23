"use client";

import { useEffect } from "react";

const ERROR_COPY = {
  message: "Something went wrong.",
  action: "Try again",
} as const;

export default function Error({
  error,
  reset,
  retry,
}: {
  error: unknown;
  reset: () => void;
  // stable in Next 16.3+, and the only one that re-fetches the segment
  retry?: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-bg px-6 text-center">
      <p className="text-[15px] text-text">{ERROR_COPY.message}</p>
      <button
        type="button"
        onClick={() => (retry ?? reset)()}
        className="min-h-11 rounded-[10px] border-[0.5px] border-border-strong px-3.5 py-2 text-text-secondary transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
      >
        {ERROR_COPY.action}
      </button>
    </div>
  );
}
