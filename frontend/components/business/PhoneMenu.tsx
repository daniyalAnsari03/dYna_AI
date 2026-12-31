"use client";

import { t } from "@/lib/businessWords";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import LogoutDialog from "@/components/auth/LogoutDialog";
import { useAccount } from "@/components/auth/UserRow";
import { matchName } from "@/components/search/SearchDialog";
import { AccountCard, SettingRow } from "@/components/settings/PhoneSettings";
import MobilePage, { RoundButton, SearchBar } from "@/components/shell/MobilePage";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon from "@/components/ui/icons";
import { LogoText } from "@/components/ui/Logo";
import Modal from "@/components/ui/Modal";
import PopMenu from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { ACCOUNT, findChats } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import { everyChat, loadChats, useChatList } from "@/lib/businessChats";
import type { ChatRow } from "@/lib/businessWork";
import { leavesPage } from "@/lib/phoneGo";
import { useIsPhone } from "@/lib/useIsPhone";
import { DarkLightSwitch } from "@/components/ui/TwoWaySwitch";
import LanguageSwitch from "./LanguageSwitch";
import { deleteState } from "./chatPages";
import { ErrorLine, GHOST_BTN } from "./parts";
import { Leave, WithBusiness } from "./WithBusiness";

const CHAT = "/business/chat";

/** The phone drawer of Business: its chats, and Settings, Search and New chat at the bottom. */
export function BusinessSidebar({
  openId,
  onSearch,
  onClose,
}: {
  openId: string | null;
  onSearch: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const list = useChatList();
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  useEffect(() => void loadChats(), []);
  const [chosen, setChosen] = useState<string | null>(null);
  // a chat has a new address each time, so its page is made ready before somebody presses
  useEffect(() => void [CHAT, ACCOUNT, `${CHAT}/${crypto.randomUUID()}`].forEach((href) => router.prefetch(href)), [router]);
  const go = (href: string) => {
    if (!leavesPage(href)) {
      onClose();
      return;
    }
    // the drawer goes when the page is there (BusinessFrame), so the page before is not seen again
    setChosen(href);
    router.push(href);
  };
  const remove = (chat: ChatRow) =>
    setConfirm(deleteState(chat, () => chat.id === openId && router.replace(CHAT)));

  return (
    <aside
      className="m-text ui-side-edge flex h-full w-full flex-col px-6 pt-[calc(var(--m-top)+4px)] text-[16px]"
      style={{ background: "var(--m-side)", boxShadow: "var(--m-side-shadow)" }}
    >
      <Link href="/new" aria-label={t("Open the dYna chat")} className="ui-focus flex w-fit shrink-0 rounded">
        <LogoText size={30} />
      </Link>
      <h2 className="shrink-0 pb-2 pt-6 text-[15px] text-text-secondary">{t("Recent chats")}</h2>
      <div className="chat-scrollbar m-side-list -mx-2.5 min-h-0 flex-1 overflow-y-auto px-2.5 pb-[104px]">
        {list !== null && list.rows.length === 0 && <p className="py-2 text-text-secondary">{t("No chats yet")}</p>}
        {list?.rows.map((chat) => {
          const on = chosen === null ? chat.id === openId : chosen === `${CHAT}/${chat.id}`;
          return (
            <div key={chat.id} className={`-mx-2.5 flex h-12 items-center rounded-[14px] ${on ? "bg-side-on" : ""}`}>
              <button
                type="button"
                aria-current={on ? "page" : undefined}
                onClick={() => go(`${CHAT}/${chat.id}`)}
                className="ui-focus h-full min-w-0 flex-1 truncate rounded-[14px] pl-2.5 text-left leading-[48px]"
              >
                {chat.title}
              </button>
              <PopMenu
                label={t`Actions for ${chat.title}`}
                width={150}
                triggerClassName="ui-focus grid size-11 shrink-0 place-items-center rounded-full text-text-secondary"
                items={[{ label: t("Delete"), icon: <Icon name="trash" size={16} />, danger: true, onSelect: () => remove(chat) }]}
              >
                <Icon name="dots" size={18} strokeWidth={2} />
              </PopMenu>
            </div>
          );
        })}
      </div>
      <div className="absolute inset-x-4 bottom-9 flex items-center gap-[9px]">
        <button
          type="button"
          aria-label={t("Settings")}
          onClick={() => go(ACCOUNT)}
          className="ui-focus m-round"
          style={{ background: "var(--m-side-round)" }}
        >
          <Icon name="gear" size={21} />
        </button>
        <button
          type="button"
          onClick={onSearch}
          className="ui-focus h-11 min-w-0 flex-1 rounded-[22px] pl-[18px] text-left text-text-secondary"
          style={{ background: "var(--m-side-round)" }}
        >
          {t("Search")}
        </button>
        <button type="button" aria-label={t("New chat")} onClick={() => go(CHAT)} className="ui-focus m-round is-main">
          <Icon name="compose" size={20} />
        </button>
      </div>
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </aside>
  );
}

/** Search in the chats of Business; the dYna chats are never in it. */
export function ChatSearch({ open, onMenu, onClose }: { open: boolean; onMenu: () => void; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      label={t("Search your business chats")}
      initialFocus="input"
      mobile="page"
      className="flex h-full max-h-none w-full flex-col overflow-hidden rounded-none border-0"
    >
      <SearchPage onMenu={onMenu} onClose={onClose} />
    </Modal>
  );
}

function SearchPage({ onMenu, onClose }: { onMenu: () => void; onClose: () => void }) {
  const router = useRouter();
  const [chats, setChats] = useState<ChatRow[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [query, setQuery] = useState("");
  const needle = query.trim();
  const found = useMemo(() => findChats(chats ?? [], query), [chats, query]);

  useEffect(() => {
    let here = true;
    everyChat().then(
      (rows) => here && setChats(rows),
      (reason: unknown) => here && setProblem(businessErrorMessage(reason)),
    );
    return () => {
      here = false;
    };
  }, [round]);

  const open = (chat: ChatRow | undefined) => {
    if (chat === undefined) return;
    const href = `${CHAT}/${chat.id}`;
    if (leavesPage(href)) router.push(href);
    else onClose();
  };

  return (
    <MobilePage
      sheet
      bar={
        <>
          <RoundButton icon="menu" label={t("Open sidebar")} onClick={onMenu} />
          <SearchBar
            closeLabel={t("Close")}
            onClose={onClose}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") open(found[0]);
            }}
            placeholder={t("Search")}
            aria-label={t("Search your business chats")}
            enterKeyHint="search"
          />
        </>
      }
    >
      <div className="px-6 pt-[18px]">
        {problem !== null ? (
          <div className="flex flex-col items-start gap-3">
            <ErrorLine>{problem}</ErrorLine>
            <button
              type="button"
              className={GHOST_BTN}
              onClick={() => {
                setProblem(null);
                setRound((now) => now + 1);
              }}
            >
              {t("Try again")}
            </button>
          </div>
        ) : chats === null ? (
          <DelayedSkeleton>
            {[46, 34, 52, 40].map((width) => (
              <div key={width} className="flex h-[43px] items-center">
                <Skeleton className="h-3.5" style={{ width: `${width}%` }} />
              </div>
            ))}
          </DelayedSkeleton>
        ) : (
          <>
            <p aria-live="polite" className="mb-2 text-[15px] font-medium text-text-secondary">
              {needle !== ""
                ? `${found.length} ${found.length === 1 ? "result" : "results"}`
                : found.length === 0
                  ? t("No chats yet")
                  : t("Recent chats")}
            </p>
            {found.map((chat) => (
              <button
                key={chat.id}
                type="button"
                onClick={() => open(chat)}
                className="ui-focus flex h-[43px] w-full items-center gap-[17px] rounded-lg text-left text-[15.5px] active:opacity-75"
              >
                <Icon name="chat" size={17} className="text-text-secondary" />
                <span className="min-w-0 flex-1 truncate">{matchName(chat.title, needle)}</span>
              </button>
            ))}
          </>
        )}
      </div>
    </MobilePage>
  );
}

/** Settings of the person, on a phone; a computer has them in the dYna sidebar. */
export function AccountPage() {
  const phone = useIsPhone();
  return (
    <WithBusiness>
      {(business) => (phone ? <Account owner={business.me.role === "owner"} /> : <Leave />)}
    </WithBusiness>
  );
}

function Account({ owner }: { owner: boolean }) {
  const router = useRouter();
  const account = useAccount();
  const [leaving, setLeaving] = useState(false);
  return (
    <div className="text-[16px]">
      <h1 className="mb-5 px-[17px] text-[27px] font-bold">{t("Settings")}</h1>
      <AccountCard {...account} />
      {owner && (
        <div className="m-group">
          <SettingRow icon="shop" label={t("Business settings")} onClick={() => router.push("/business/settings")} />
        </div>
      )}
      <div className="m-group !mb-0">
        <div className="m-row">
          <Icon name="sun" size={20} />
          <DarkLightSwitch phone label={t("Appearance")} dark={t("Dark")} light={t("Light")} />
        </div>
        <div className="m-row">
          <Icon name="globe" size={20} />
          <LanguageSwitch phone />
        </div>
        <SettingRow icon="logout" label={t("Log out")} danger onClick={() => setLeaving(true)} />
      </div>
      <LogoutDialog open={leaving} onClose={() => setLeaving(false)} logout={account.logout} />
    </div>
  );
}
