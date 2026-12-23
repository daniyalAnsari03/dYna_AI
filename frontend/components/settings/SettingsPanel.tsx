"use client";

import { useEffect, useState, type FormEvent } from "react";
import ServiceStatus from "@/components/chat/ServiceStatus";
import PanelFrame, { EmptyRow, PanelError, Pills } from "@/components/shell/PanelFrame";
import { LINE, LIST } from "@/components/shell/PanelRow";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon from "@/components/ui/icons";
import Modal, { useModalClose } from "@/components/ui/Modal";
import PopMenu from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import Switch from "@/components/ui/Switch";
import {
  approveMemory,
  clearMemoryCategory,
  createMemory,
  deleteMemory,
  friendlyErrorMessage,
  getMemorySettings,
  isApiError,
  listMemories,
  rejectMemory,
  updateMemory,
  updateMemorySettings,
} from "@/lib/api";
import { useIsPhone } from "@/lib/useIsPhone";
import PhoneSettings from "./PhoneSettings";
import type { Memory, MemoryAppliesWhen, MemoryCategory, MemorySettings } from "@/lib/types";

const CATEGORY_TEXT: Record<MemoryCategory, { label: string; hint: string }> = {
  preference: { label: "Preferences", hint: "How you like answers and files" },
  profile: { label: "Profile", hint: "Facts about you and your business" },
  instruction: { label: "Instructions", hint: "Rules dYna should always follow" },
  task_summary: { label: "Task summaries", hint: "Short notes about finished tasks" },
  decision: { label: "Decisions", hint: "Choices you have made" },
  other: { label: "Other", hint: "Anything else" },
};
const CATEGORIES = Object.keys(CATEGORY_TEXT) as MemoryCategory[];

const APPLIES_WHEN_LABELS: Record<MemoryAppliesWhen, string> = {
  always: "Always",
  documents: "Only for reports and documents",
  email: "Only for emails",
  chat: "Only for normal chat (not reports or emails)",
};
const APPLIES_WHEN = Object.keys(APPLIES_WHEN_LABELS) as MemoryAppliesWhen[];
const MAX_MEMORY_CHARS = 500;

type Tab = "memory" | "saved-memories" | "pending-suggestions";
const TAB_TITLES: Record<Tab, string> = {
  memory: "Memory",
  "saved-memories": "Saved memories",
  "pending-suggestions": "Pending suggestions",
};
type Loaded = { memories: Memory[]; settings: MemorySettings };

function messageFor(reason: unknown): string {
  return isApiError(reason) ? reason.message : friendlyErrorMessage(reason);
}

function meta(memory: Memory): string {
  return `${CATEGORY_TEXT[memory.category].label} · ${APPLIES_WHEN_LABELS[memory.applies_when ?? "always"]}`;
}

function toTab(value: string | null): Tab {
  return value === "saved-memories" || value === "pending-suggestions" ? value : "memory";
}

export default function SettingsPanel({ section }: { section: string | null }) {
  const phone = useIsPhone();
  return phone && section === null ? <PhoneSettings /> : <SettingsTabs section={section} />;
}

function SettingsTabs({ section }: { section: string | null }) {
  const phone = useIsPhone();
  const [tab, setTab] = useState<Tab>(() => toTab(section));
  const [data, setData] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([listMemories(controller.signal), getMemorySettings(controller.signal)])
      .then(([memories, settings]) => {
        if (controller.signal.aborted) return;
        setData({ memories, settings });
        setLoadError(null);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setLoadError(messageFor(reason));
      });
    return () => controller.abort();
  }, [attempt]);

  const reload = () => setAttempt((value) => value + 1);

  async function change(run: () => Promise<unknown>): Promise<void> {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    try {
      await run();
      reload();
    } catch (reason) {
      setActionError(messageFor(reason));
    } finally {
      setBusy(false);
    }
  }

  const pending = data?.memories.filter((memory) => memory.status === "pending") ?? [];
  const saved = data?.memories.filter((memory) => memory.status === "active") ?? [];
  const tabs = [
    { id: "memory", label: "Memory" },
    { id: "saved-memories", label: "Saved memories" },
    {
      id: "pending-suggestions",
      label: pending.length > 0 ? `Pending suggestions ${pending.length}` : "Pending suggestions",
    },
  ];

  return (
    <PanelFrame
      title={phone ? TAB_TITLES[tab] : "Settings"}
      subtitle="Manage how dYna remembers and uses your preferences."
      tabs={phone ? undefined : tabs}
      active={tab}
      onTab={(id) => {
        setTab(toTab(id));
        setActionError(null);
      }}
      busy={data === null}
    >
      <div className="pt-5 max-lg:pt-0">
        {actionError !== null && (
          <div className="mb-3">
            <PanelError message={actionError} />
          </div>
        )}
        {loadError !== null ? (
          <PanelError
            message={loadError}
            onRetry={() => {
              setLoadError(null);
              setData(null);
              reload();
            }}
          />
        ) : data === null ? (
          <LoadingBody tab={tab} />
        ) : (
          <div key={tab} className="ui-fade-in">
            {tab === "memory" && (
              <MemoryTab
                settings={data.settings}
                onChange={(next) => {
                  if (busy) return;
                  const before = data;
                  // the switch moves at once and goes back when saving fails
                  setData({ ...data, settings: { ...data.settings, ...next } });
                  void change(async () => {
                    try {
                      await updateMemorySettings(next);
                    } catch (reason) {
                      setData(before);
                      throw reason;
                    }
                  });
                }}
              />
            )}
            {tab === "saved-memories" && <SavedTab memories={saved} onChanged={reload} />}
            {tab === "pending-suggestions" && (
              <PendingTab
                memories={pending}
                busy={busy}
                onApprove={(id) => void change(() => approveMemory(id))}
                onReject={(id) => void change(() => rejectMemory(id))}
              />
            )}
          </div>
        )}
      </div>
    </PanelFrame>
  );
}

function SwitchRow({
  label,
  hint,
  on,
  className,
  onToggle,
}: {
  label: string;
  hint: string;
  on: boolean;
  className: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onToggle}
      className={`ui-focus flex w-full items-center gap-3 text-left ${className}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold">{label}</span>
        <span className="mt-1 block text-[12px] text-text-secondary">{hint}</span>
      </span>
      <Switch on={on} size="md" />
    </button>
  );
}

function MemoryTab({
  settings,
  onChange,
}: {
  settings: MemorySettings;
  onChange: (next: { enabled: boolean; allowed_categories: MemoryCategory[] }) => void;
}) {
  const allowed = settings.allowed_categories;
  return (
    <>
      <div className={LIST}>
        <SwitchRow
          label="Memory"
          hint={
            settings.enabled
              ? "dYna can save and use memories in your tasks"
              : "Memory is off. dYna will not use or save memories."
          }
          on={settings.enabled}
          className="h-[68px]"
          onToggle={() => onChange({ enabled: !settings.enabled, allowed_categories: allowed })}
        />
      </div>
      <p className="mb-2.5 mt-5 text-[13px] text-text-secondary">Allowed categories</p>
      <div className={LIST}>
        {CATEGORIES.map((value) => (
          <SwitchRow
            key={value}
            {...CATEGORY_TEXT[value]}
            on={allowed.includes(value)}
            className={`h-[58px] ${LINE}`}
            onToggle={() =>
              onChange({
                enabled: settings.enabled,
                allowed_categories: allowed.includes(value)
                  ? allowed.filter((item) => item !== value)
                  : [...allowed, value],
              })
            }
          />
        ))}
      </div>
      <ServiceStatus />
    </>
  );
}

const DOTS =
  "ui-focus shrink-0 rounded-lg p-1.5 text-text-secondary transition-colors duration-150 hover:bg-sel hover:text-text data-[open=true]:bg-sel data-[open=true]:text-text";

function SavedTab({ memories, onChanged }: { memories: Memory[]; onChanged: () => void }) {
  const [filter, setFilter] = useState<MemoryCategory | "all">("all");
  const [form, setForm] = useState<{ memory: Memory | null } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const countOf = (value: MemoryCategory) =>
    memories.filter((memory) => memory.category === value).length;
  // a category that became empty has no pill any more
  const active = filter !== "all" && countOf(filter) === 0 ? "all" : filter;
  const visible = active === "all" ? memories : memories.filter((memory) => memory.category === active);

  return (
    <>
      <Pills
        label="Category"
        className="mb-3.5 max-lg:!flex-wrap"
        value={active}
        onChange={setFilter}
        items={[
          { value: "all" as const, label: `All ${memories.length}` },
          ...CATEGORIES.filter((value) => countOf(value) > 0).map((value) => ({
            value,
            label: `${CATEGORY_TEXT[value].label} ${countOf(value)}`,
          })),
        ]}
      >
        <span className="flex-1" />
        {active !== "all" && (
          <PopMenu
            label={`Actions for ${CATEGORY_TEXT[active].label}`}
            triggerClassName={DOTS}
            items={[
              {
                label: "Clear",
                icon: <Icon name="trash" size={16} />,
                onSelect: () =>
                  setConfirm({
                    title: `Clear all ${CATEGORY_TEXT[active].label.toLowerCase()}?`,
                    body: `${countOf(active)} saved ${countOf(active) === 1 ? "memory" : "memories"} will be deleted.`,
                    confirmLabel: "Clear",
                    run: async () => {
                      await clearMemoryCategory(active);
                      onChanged();
                    },
                  }),
              },
            ]}
          >
            <Icon name="dots" size={18} />
          </PopMenu>
        )}
        <button type="button" onClick={() => setForm({ memory: null })} className="ui-btn">
          Add memory
        </button>
      </Pills>

      {memories.length === 0 ? (
        <EmptyRow>
          <p className="text-text">No memories yet</p>
          <p className="mt-1">Add a preference or fact above and it will appear here.</p>
        </EmptyRow>
      ) : (
        <div className={LIST}>
          {visible.map((memory) => (
            <div key={memory.id} className={`flex min-h-[70px] items-center gap-4 py-2 ${LINE}`}>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] [overflow-wrap:anywhere]">{memory.content}</p>
                <p
                  className="mt-[5px] text-[12px] text-text-secondary"
                  title={new Date(memory.created_at).toLocaleDateString()}
                >
                  {meta(memory)}
                </p>
              </div>
              <PopMenu
                label="Memory actions"
                triggerClassName={DOTS}
                items={[
                  {
                    label: "Edit",
                    icon: <Icon name="pencil" size={16} />,
                    onSelect: () => setForm({ memory }),
                  },
                  {
                    label: "Delete",
                    icon: <Icon name="trash" size={16} />,
                    onSelect: () =>
                      setConfirm({
                        title: "Delete this memory?",
                        body: memory.content,
                        confirmLabel: "Delete",
                        run: async () => {
                          await deleteMemory(memory.id);
                          onChanged();
                        },
                      }),
                  },
                ]}
              >
                <Icon name="dots" size={18} />
              </PopMenu>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={form !== null}
        onClose={() => setForm(null)}
        labelledBy="memory-form-title"
        initialFocus="[data-autofocus]"
        className="w-full max-w-[560px] rounded-[18px] p-[26px]"
      >
        {form !== null && <MemoryForm memory={form.memory} onSaved={onChanged} />}
      </Modal>
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

const FORM_LABEL = "mb-[7px] mt-4 block text-[13px] text-text-secondary";

function MemoryForm({ memory, onSaved }: { memory: Memory | null; onSaved: () => void }) {
  const close = useModalClose();
  const [text, setText] = useState(memory?.content ?? "");
  const [category, setCategory] = useState<MemoryCategory>(memory?.category ?? "preference");
  const [appliesWhen, setAppliesWhen] = useState<MemoryAppliesWhen>(memory?.applies_when ?? "always");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const content = text.trim();
    if (!content || busy) return;
    setBusy(true);
    setError(null);
    try {
      const input = { content, category, applies_when: appliesWhen };
      await (memory === null ? createMemory(input) : updateMemory(memory.id, input));
      onSaved();
      close();
    } catch (reason) {
      setError(messageFor(reason));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} noValidate>
      <h2 id="memory-form-title" className="text-[18px] font-semibold">
        {memory === null ? "Add a memory" : "Edit memory"}
      </h2>
      <label>
        <span className={FORM_LABEL}>Memory text</span>
        <textarea
          data-autofocus
          rows={4}
          maxLength={MAX_MEMORY_CHARS}
          value={text}
          disabled={busy}
          placeholder="For example: I prefer short answers with examples."
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
          className="ui-field block resize-y"
        />
      </label>
      <p className="mt-1.5 text-[12px] text-text-secondary">{`${text.length}/${MAX_MEMORY_CHARS}`}</p>
      <div className="grid grid-cols-2 gap-3 max-lg:grid-cols-1 max-lg:gap-0">
        <label>
          <span className={FORM_LABEL}>Category</span>
          <select
            value={category}
            disabled={busy}
            onChange={(event) => setCategory(event.target.value as MemoryCategory)}
            className="ui-field"
          >
            {CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {CATEGORY_TEXT[value].label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={FORM_LABEL}>When to apply</span>
          <select
            value={appliesWhen}
            disabled={busy}
            onChange={(event) => setAppliesWhen(event.target.value as MemoryAppliesWhen)}
            className="ui-field"
          >
            {APPLIES_WHEN.map((value) => (
              <option key={value} value={value}>
                {APPLIES_WHEN_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error !== null && (
        <p role="alert" className="mt-3 text-[13px] text-bad">
          {error}
        </p>
      )}
      <div className="mt-[22px] flex justify-end gap-2">
        <button type="button" disabled={busy} onClick={close} className="ui-ghost">
          Cancel
        </button>
        <button type="submit" disabled={busy || text.trim().length === 0} className="ui-btn">
          {memory === null ? "Save memory" : "Save"}
        </button>
      </div>
    </form>
  );
}

function PendingTab({
  memories,
  busy,
  onApprove,
  onReject,
}: {
  memories: Memory[];
  busy: boolean;
  onApprove: (id: string) => void;
  onReject: (id: string) => void;
}) {
  if (memories.length === 0) return <EmptyRow>No pending suggestions.</EmptyRow>;
  return (
    <div className={LIST}>
      {memories.map((memory) => (
        <div key={memory.id} className={`flex min-h-[70px] items-center gap-4 py-2 max-lg:flex-wrap ${LINE}`}>
          <div className="min-w-0 flex-1 max-lg:basis-full">
            <p className="text-[14px] [overflow-wrap:anywhere]">{memory.content}</p>
            <p className="mt-[5px] text-[12px] text-text-secondary">
              {CATEGORY_TEXT[memory.category].label}
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => onReject(memory.id)} className="ui-ghost">
              Reject
            </button>
            <button type="button" disabled={busy} onClick={() => onApprove(memory.id)} className="ui-btn">
              Approve
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function LoadingBody({ tab }: { tab: Tab }) {
  const row = (key: number, height: string) => (
    <div key={key} className={`flex items-center gap-3 ${height} ${LINE}`}>
      <div className="flex-1">
        <Skeleton className="h-3.5" style={{ width: 90 + ((key * 47) % 80) }} />
        <Skeleton className="mt-2 h-2.5 w-[210px]" />
      </div>
      <Skeleton className={tab === "memory" ? "h-[22px] w-[38px] !rounded-xl" : "h-3 w-[18px]"} />
    </div>
  );
  return (
    <DelayedSkeleton>
      {tab === "memory" ? (
        <>
          <div className={LIST}>{row(0, "h-[68px]")}</div>
          <p className="mb-2.5 mt-5 text-[13px] text-text-secondary">Allowed categories</p>
          <div className={LIST}>{CATEGORIES.map((_, index) => row(index + 1, "h-[58px]"))}</div>
        </>
      ) : (
        <div className={LIST}>{[1, 2, 3, 4].map((index) => row(index, "h-[70px]"))}</div>
      )}
    </DelayedSkeleton>
  );
}
