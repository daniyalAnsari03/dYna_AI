"use client";

import { said, t } from "@/lib/businessWords";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Icon from "@/components/ui/icons";
import Switch from "@/components/ui/Switch";
import { whenText, type MyBusiness } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import {
  byDay, deviceState, KIND, kindsOf, listNotices, noticeSettings, readNotice, setUnread, turnOff, turnOn,
  type DeviceState, type Notice, type NoticeChanges, type NoticeKind, type NoticeList, type NoticeSettings,
} from "@/lib/businessNotices";
import { NOTICES } from "./Bell";
import { Named } from "./DataView";
import { Empty, Head, Lines, More, TOGGLE, usePages } from "./listParts";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Row, TITLE } from "./parts";
import { FIELD, LABEL } from "./SetupFields";
import { useLoaded } from "./useLoaded";
import { WithBusiness } from "./WithBusiness";

/** The bell: everything that was told, and what rings when. */

export const NoticesPage = () => <WithBusiness>{(business) => <Notices business={business} />}</WithBusiness>;
export const NoticeSettingsPage = () => <WithBusiness>{(business) => <SettingsView business={business} />}</WithBusiness>;

/** "Lawn, Red is low": the news of a product shows its colour. */
const titleOf = ({ kind, title }: Notice) => (kind === "stock" ? <Named name={title.replace(/ is (low|finished)$/, "")}>{said(title)}</Named> : said(title));

function Notices({ business }: { business: MyBusiness }) {
  const router = useRouter();
  const settings = useLoaded("settings", () => noticeSettings());
  const { list, error, more } = usePages<Notice, NoticeList>("notices", (offset) => listNotices(offset), (row) => row.id);
  const [readNow, setReadNow] = useState<{ all: NoticeList | null; ids: readonly string[] }>({ all: null, ids: [] });
  const [problem, setProblem] = useState<string | null>(null);
  const isRead = (row: Notice) => row.read || readNow.ids.includes(row.id) || (readNow.all?.rows.some((one) => one.id === row.id) ?? false);
  useEffect(() => {
    if (list !== null) setUnread(list.unread);
  }, [list]);

  const open = (row: Notice) => {
    if (!isRead(row) && list !== null) {
      setReadNow((now) => ({ ...now, ids: [...now.ids, row.id] }));
      setUnread(Math.max(0, list.unread - readNow.ids.length - 1));
      void readNotice(row.id).catch(() => undefined);
    }
    router.push(row.link);
  };
  const readAll = async () => {
    setProblem(null);
    try {
      await readNotice(null);
      setReadNow((now) => ({ ...now, all: list }));
      setUnread(0);
    } catch (reason) {
      setProblem(businessErrorMessage(reason));
    }
  };
  const anyNew = list?.rows.some((row) => !isRead(row)) ?? false;
  return (
    <>
      <Head title={t("Notifications")} button={null} onClick={() => undefined} />
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        <button type="button" onClick={() => router.push(`${NOTICES}/settings`)} className={`ui-focus ${TOGGLE}`}>
          <Icon name="gear" size={16} />{" "}{t("Settings")}
        </button>
        {anyNew && (
          <button type="button" onClick={() => void readAll()} className={`ui-focus ${TOGGLE}`}>
            <Icon name="check" size={16} />{" "}{t("Mark all as read")}
          </button>
        )}
      </div>
      {settings.data !== null && <ThisDevice business={business} pushKey={settings.data.push_key} quietWhenOn />}
      <ErrorLine>{error ?? problem}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty icon="bell" text={t("Nothing yet. When something happens in your shop, you will see it here.")} button={null} onClick={() => undefined} />
      ) : (
        <>
          {byDay(list.rows).map(({ day, rows }) => (
            <section key={day} aria-label={day} className="shrink-0">
              <h2 className="mb-1.5 ml-0.5 text-[12.5px] font-medium text-text-secondary">{day}</h2>
              <div className={BOX}>
                {rows.map((row) => (
                  <Row
                    key={row.id}
                    left={<IconBox name={KIND[row.kind].icon} />}
                    title={isRead(row) ? titleOf(row) : <><span className="font-semibold">{titleOf(row)}</span><span className="sr-only">{t(", new")}</span></>}
                    sub={row.kind === "stock" ? <Named name={row.body.replace(/\.$/, "")}>{said(row.body)}</Named> : said(row.body)}
                    right={
                      <span className="flex shrink-0 items-center gap-2 text-[12.5px] tabular-nums text-text-secondary">
                        {day === "Today" || day === "Yesterday" ? clockOf(row.at) : whenText(row.at)}
                        <span aria-hidden="true" className={`size-2 rounded-full ${isRead(row) ? "" : "bg-bad"}`} />
                      </span>
                    }
                    onClick={() => open(row)}
                  />
                ))}
              </div>
            </section>
          ))}
          {list.rows.length < list.total && <More onClick={() => void more()} />}
        </>
      )}
    </>
  );
}

const clockOf = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();

// ------------------------------------------------------------------ this phone or browser

const SAYS: Record<DeviceState, { title: string; sub: string }> = {
  on: { get title() { return t("Notifications are on"); }, get sub() { return t("This phone or computer rings, also when the app is closed."); } },
  off: { get title() { return t("Turn on notifications"); }, get sub() { return t("This phone or computer then rings, also when the app is closed."); } },
  blocked: { get title() { return t("Notifications are blocked"); }, get sub() { return t("Open the settings of your browser, allow notifications for this page, and load it again."); } },
  install: { get title() { return t("Add dYna Business to your Home Screen"); }, get sub() { return t("An iPhone rings only for an app on the Home Screen."); } },
  unsupported: { get title() { return t("This browser cannot ring"); }, get sub() { return t("Open dYna in Chrome, Edge, Firefox or Safari. The bell here works without it."); } },
};
const steps = () => [t("Open this page in Safari."), t("Press the Share button."), t("Press “Add to Home Screen”, then “Add”."), t("Open dYna Business from the Home Screen and log in."), t("Press the bell, then “Turn on”.")];

/** quietWhenOn: on the list it takes no room once it is on */
function ThisDevice({ business, pushKey, quietWhenOn = false }: { business: MyBusiness; pushKey: string | null; quietWhenOn?: boolean }) {
  const [state, setState] = useState<DeviceState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let open = true;
    const look = () => void deviceState().then((now) => open && setState(now), () => open && setState("unsupported"));
    look();
    window.addEventListener("focus", look);
    return () => {
      open = false;
      window.removeEventListener("focus", look);
    };
  }, []);
  if (state === null || pushKey === null || (quietWhenOn && (state === "on" || state === "unsupported"))) return null;
  const userId = business.me.user_id;
  const press = async () => {
    setBusy(true);
    setError(null);
    try {
      if (state === "on") {
        await turnOff(userId);
        setState("off");
      } else setState(await turnOn(userId, pushKey));
    } catch {
      setError(t("This did not work. Check your internet and try again."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label={t("This phone or computer")} className={`${BOX} flex shrink-0 flex-col gap-3 px-4 py-3.5`}>
      <div className="flex items-center gap-3 max-lg:flex-wrap">
        <IconBox name="bell" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{SAYS[state].title}</p>
          <p className="mt-0.5 text-[12.5px] leading-[1.4] text-text-secondary max-lg:text-[13.5px]">{SAYS[state].sub}</p>
        </div>
        {(state === "on" || state === "off") && (
          <button type="button" disabled={busy} onClick={() => void press()} className={`${state === "on" ? GHOST_BTN : MAIN_BTN} max-lg:w-full`}>
            {busy ? t("Please wait…") : state === "on" ? t("Turn off") : t("Turn on")}
          </button>
        )}
      </div>
      {state === "install" && (
        <ol className="ml-5 list-decimal space-y-1 leading-[1.5]">
          {steps().map((step) => <li key={step}>{step}</li>)}
        </ol>
      )}
      <ErrorLine>{error}</ErrorLine>
    </section>
  );
}

// ------------------------------------------------------------------ settings

function SettingsView({ business }: { business: MyBusiness }) {
  const { data, error } = useLoaded("settings", () => noticeSettings());
  // what was changed here comes first, until the server has answered
  const [mine, setMine] = useState<NoticeSettings | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const now = mine ?? data;
  const change = async (part: NoticeChanges) => {
    if (now === null) return;
    const before = now;
    setMine({ ...now, ...part });
    setProblem(null);
    try {
      await noticeSettings(part);
    } catch (reason) {
      setMine(before);
      setProblem(businessErrorMessage(reason));
    }
  };
  return (
    <>
      <h1 className={`${TITLE} shrink-0 max-lg:sr-only`}>{t("Notification settings")}</h1>
      <ErrorLine>{error ?? problem}</ErrorLine>
      {now === null ? (
        error === null && <Lines />
      ) : (
        <>
          <ThisDevice business={business} pushKey={now.push_key} />
          <Kinds settings={now} kinds={kindsOf(now, business.shop.sections)} change={change} />
          <Times settings={now} asks={now.kinds.some((kind) => kind === "ask" || kind === "answer")} change={change} />
        </>
      )}
    </>
  );
}

type Change = (part: NoticeChanges) => Promise<void>;

function Toggle({ label, sub, on, onChange }: { label: string; sub?: string; on: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onChange}
      className="flex w-full items-center gap-3 border-t border-row-line px-4 py-3 text-left outline-none first:border-t-0 hover:bg-card-strip focus-visible:bg-card-strip"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        {sub !== undefined && <span className="mt-0.5 block text-[12.5px] leading-[1.4] text-text-secondary max-lg:text-[13.5px]">{sub}</span>}
      </span>
      <Switch on={on} size="md" />
    </button>
  );
}

function Kinds({ settings, kinds, change }: { settings: NoticeSettings; kinds: NoticeKind[]; change: Change }) {
  const { off } = settings;
  if (kinds.length === 0) return null;
  return (
    <section aria-label={t("What you want to know")} className="shrink-0">
      <h2 className="mb-2 font-medium">{t("What you want to know")}</h2>
      <div className={BOX}>
        {kinds.map((kind) => (
          <Toggle
            key={kind}
            label={KIND[kind].label}
            sub={KIND[kind].sub}
            on={!off.includes(kind)}
            onChange={() => void change({ off: off.includes(kind) ? off.filter((one) => one !== kind) : [...off, kind] })}
          />
        ))}
      </div>
    </section>
  );
}

function Times({ settings, asks, change }: { settings: NoticeSettings; asks: boolean; change: Change }) {
  const summary = settings.kinds.includes("summary") && !settings.off.includes("summary");
  return (
    <section aria-label={t("When it rings")} className="shrink-0">
      <h2 className="mb-2 font-medium">{t("When it rings")}</h2>
      <div className={BOX}>
        <Toggle label={t("Quiet at night")} sub={t("What happens in this time rings once, when it is over")} on={settings.quiet} onChange={() => void change({ quiet: !settings.quiet })} />
        {settings.quiet && (
          <div className="grid grid-cols-2 gap-3 border-t border-row-line px-4 py-3 max-[359px]:grid-cols-1">
            <Clock label={t("Quiet from")} value={settings.quiet_from} onChange={(quiet_from) => void change({ quiet_from })} />
            <Clock label={t("Quiet until")} value={settings.quiet_to} onChange={(quiet_to) => void change({ quiet_to })} />
          </div>
        )}
        {settings.quiet && asks && (
          <Toggle label={t("A question for an OK rings also at night")} on={settings.ask_in_quiet} onChange={() => void change({ ask_in_quiet: !settings.ask_in_quiet })} />
        )}
        {summary && (
          <div className="border-t border-row-line px-4 py-3">
            <Clock label={t("Night summary at")} value={settings.summary_at} onChange={(summary_at) => void change({ summary_at })} />
          </div>
        )}
      </div>
    </section>
  );
}

function Clock({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block min-w-0">
      <span className={LABEL}>{label}</span>
      <input type="time" required className={FIELD} value={value} onChange={(event) => event.target.value !== "" && onChange(event.target.value)} />
    </label>
  );
}

