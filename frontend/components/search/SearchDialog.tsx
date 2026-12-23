"use client";

import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import Icon from "@/components/ui/icons";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import Modal from "@/components/ui/Modal";
import MobilePage, { RoundButton } from "@/components/shell/MobilePage";
import type { DisplayTask } from "@/lib/taskPreferences";
import { useIsPhone } from "@/lib/useIsPhone";

const DAY = 86_400_000;

function startOfToday(now: number): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function groupOf(time: number, today: number): string {
  if (!Number.isFinite(time)) return "Older";
  if (time >= today) return "Today";
  if (time >= today - DAY) return "Yesterday";
  if (time >= today - 7 * DAY) return "Previous 7 days";
  if (time >= today - 30 * DAY) return "Previous 30 days";
  return "Older";
}

function timeOf(time: number, now: number, today: number): string {
  if (!Number.isFinite(time)) return "";
  if (time >= today) {
    const minutes = Math.floor((now - time) / 60_000);
    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
    const hours = Math.floor(minutes / 60);
    return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  }
  const days = Math.ceil((today - time) / DAY);
  if (days <= 1) return "Yesterday";
  if (days <= 30) return `${days} days ago`;
  return new Date(time).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** The matched part of a task name, underlined. */
export function matchName(name: string, needle: string): ReactNode {
  const at = needle ? name.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  if (at < 0) return name;
  return (
    <>
      {name.slice(0, at)}
      <b className="font-semibold shadow-[inset_0_-1.5px_0_var(--text)]">
        {name.slice(at, at + needle.length)}
      </b>
      {name.slice(at + needle.length)}
    </>
  );
}

/** A chat with a short name is still found by the words of its first question. */
function findable(task: DisplayTask): string {
  return `${task.goal}\n${task.firstQuestion ?? ""}`.toLowerCase();
}

export function searchTasks(tasks: DisplayTask[], query: string): DisplayTask[] {
  const needle = query.trim().toLowerCase();
  const newest = [...tasks].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return needle ? newest.filter((task) => findable(task).includes(needle)) : newest;
}

/** Task rows while the list loads. */
function LoadingRows({ row }: { row: string }) {
  return (
    <DelayedSkeleton>
      {[46, 34, 52, 40, 30, 48].map((width) => (
        <div key={width} className={`flex items-center ${row}`}>
          <Skeleton className="size-[17px]" />
          <Skeleton className="h-3.5" style={{ width: `${width}%` }} />
        </div>
      ))}
    </DelayedSkeleton>
  );
}

type SearchDialogProps = {
  open: boolean;
  tasks: DisplayTask[];
  loading: boolean;
  onClose: () => void;
  onSelect: (task: DisplayTask) => void;
};

export default function SearchDialog(props: SearchDialogProps) {
  const phone = useIsPhone();
  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      label="Search your tasks"
      initialFocus="input"
      mobile="page"
      className="flex h-[600px] max-h-[calc(100dvh-32px)] w-[780px] max-w-full flex-col overflow-hidden rounded-[18px] max-lg:h-full max-lg:max-h-none max-lg:w-full max-lg:rounded-none max-lg:border-0 lg:-translate-y-5"
    >
      {phone ? <PhoneSearch {...props} /> : <SearchBody {...props} />}
    </Modal>
  );
}

/** The search page of a phone (docs/ui-final 48). */
function PhoneSearch({ tasks, loading, onClose, onSelect }: SearchDialogProps) {
  const [query, setQuery] = useState("");
  const needle = query.trim();
  const results = useMemo(() => searchTasks(tasks, query).slice(0, 100), [tasks, query]);
  return (
    <MobilePage
      sheet
      bar={
        <>
          <RoundButton icon="back" label="Back" onClick={onClose} />
          <label className="ml-px flex h-11 min-w-0 flex-1 items-center gap-3.5 rounded-[22px] bg-m-round px-[15px]">
            <Icon name="search" size={20} className="text-text-secondary" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && results[0]) onSelect(results[0]);
              }}
              placeholder="Search tasks"
              aria-label="Search your tasks"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-text-secondary placeholder:opacity-100"
            />
          </label>
        </>
      }
    >
      <div className="px-6 pt-[18px]">
        <p aria-live="polite" className="mb-2 text-[15px] font-medium text-text-secondary">
          {needle !== "" && !(loading && tasks.length === 0)
            ? results.length === 1
              ? "1 result"
              : `${results.length} results`
            : results.length === 0 && !loading
              ? "No tasks yet"
              : "Recents"}
        </p>
        {loading && tasks.length === 0 && <LoadingRows row="h-[43px] gap-[17px]" />}
        {results.map((task) => (
          <button
            key={task.id}
            type="button"
            onClick={() => onSelect(task)}
            className="ui-focus flex h-[43px] w-full items-center gap-[17px] rounded-lg text-left text-[15.5px] active:opacity-75"
          >
            <Icon name="chat" size={17} className="text-text-secondary" />
            <span className="min-w-0 flex-1 truncate">{matchName(task.goal, needle)}</span>
          </button>
        ))}
      </div>
    </MobilePage>
  );
}

function SearchBody({ tasks, loading, onClose, onSelect }: SearchDialogProps) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [now] = useState(() => Date.now());
  const today = startOfToday(now);
  const needle = query.trim();
  const results = useMemo(() => searchTasks(tasks, query).slice(0, 100), [tasks, query]);
  const active = Math.min(cursor, Math.max(0, results.length - 1));

  const choose = (task: DisplayTask | undefined) => {
    if (task) onSelect(task);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      choose(results[active]);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (results.length === 0) return;
    const next = (active + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
    setCursor(next);
    document.getElementById(`search-row-${next}`)?.scrollIntoView({ block: "nearest" });
  };

  return (
    <>
      <div className="flex h-16 shrink-0 items-center gap-3.5 border-b border-input-line px-[22px] text-[16px]">
        <Icon name="search" size={20} className="text-text-secondary" />
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setCursor(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Search your tasks"
          aria-label="Search your tasks"
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-expanded="true"
          aria-controls="search-results"
          aria-activedescendant={results.length ? `search-row-${active}` : undefined}
          className="min-w-0 flex-1 bg-transparent text-text outline-none placeholder:text-text-secondary placeholder:opacity-100"
        />
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="ui-focus rounded text-text-secondary transition-colors duration-150 hover:text-text"
        >
          <Icon name="close" size={20} />
        </button>
      </div>

      <div id="search-results" role="listbox" aria-label="Tasks" className="chat-scrollbar min-h-0 flex-1 overflow-y-auto px-3 py-2.5">
        {loading && tasks.length === 0 && <LoadingRows row="h-11 gap-[13px] px-3.5" />}
        {needle !== "" && !(loading && tasks.length === 0) && (
          <p aria-live="polite" className="px-3.5 pb-1.5 pt-3 text-[12px] text-text-secondary">
            {results.length === 1 ? "1 result" : `${results.length} results`}
          </p>
        )}
        {needle === "" && results.length === 0 && !loading && (
          <p className="px-3.5 pb-1.5 pt-3 text-[12px] text-text-secondary">No tasks yet</p>
        )}
        {results.map((task, index) => {
          const time = Date.parse(task.created_at);
          const group = groupOf(time, today);
          const previous = results[index - 1];
          const heading =
            needle === "" &&
            (previous === undefined || groupOf(Date.parse(previous.created_at), today) !== group);
          // the group heading already says it
          const text = needle === "" && group === "Yesterday" ? "" : timeOf(time, now, today);
          return (
            <div key={task.id}>
              {heading && (
                <p className="px-3.5 pb-1.5 pt-3 text-[12px] text-text-secondary">{group}</p>
              )}
              <button
                id={`search-row-${index}`}
                type="button"
                role="option"
                aria-selected={index === active}
                tabIndex={-1}
                onClick={() => choose(task)}
                onPointerMove={() => setCursor(index)}
                className={`flex h-11 w-full items-center gap-[13px] rounded-[10px] px-3.5 text-left text-[14px] transition-colors duration-150 ${
                  index === active ? "bg-sel" : ""
                }`}
              >
                <Icon name="chat" size={17} className="text-text-secondary" />
                <span className="min-w-0 flex-1 truncate">{matchName(task.goal, needle)}</span>
                <span className="shrink-0 text-[12px] text-text-secondary">{text}</span>
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
