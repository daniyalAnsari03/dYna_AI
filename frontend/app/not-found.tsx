import Link from "next/link";

const NOT_FOUND_COPY = {
  message: "Page not found.",
  action: "Go to home",
} as const;

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-bg px-6 text-center">
      <p className="text-[15px] text-text">{NOT_FOUND_COPY.message}</p>
      <Link
        href="/"
        className="min-h-11 rounded-[10px] border-[0.5px] border-border-strong px-3.5 py-2 text-text-secondary transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
      >
        {NOT_FOUND_COPY.action}
      </Link>
    </div>
  );
}
