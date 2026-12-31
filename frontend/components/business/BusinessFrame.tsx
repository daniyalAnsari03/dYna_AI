"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BackRow, MobileBar, RoundButton } from "@/components/shell/MobilePage";
import PhoneDrawer from "@/components/shell/PhoneDrawer";
import Icon from "@/components/ui/icons";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { ACCOUNT, businessNav, phoneNav, ROLE_LABEL, type MyBusiness, type NavItem, type Role } from "@/lib/business";
import { justAsked, useChat, useChatList } from "@/lib/businessChats";
import { closeDialog, openDialog, type BusinessDialogState } from "@/lib/businessDialogs";
import { loadBusiness, retryBusiness, useBusiness } from "@/lib/businessStore";
import { t, useLanguage } from "@/lib/businessWords";
import { enterAgain } from "@/lib/pageEnter";
import { useIsPhone } from "@/lib/useIsPhone";
import AccountMenu from "./AccountMenu";
import { Bell, BellWork } from "./Bell";
import BusinessDialogs from "./BusinessDialogs";
import { deleteState, SidebarChats } from "./chatPages";
import Intro from "./Intro";
import { BusinessSidebar, ChatSearch } from "./PhoneMenu";
import PillIcon from "./PillIcon";
import { BOX, BusinessDialog, BusinessLogo, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";

const HOME = "/business";
const SETUP = "/business/setup";
const CHAT = "/business/chat";
const SHOP_SETTINGS = "/business/settings";
/** Pages that name themselves on a phone, with what their "+" opens and for whom. */
const LISTS: Record<string, { title: string; roles: readonly Role[]; add: BusinessDialogState }> = {
  "/business/products": { get title() { return t("Products & stock"); }, roles: ["owner", "manager"], add: { kind: "add" } },
  "/business/sales": { get title() { return t("Sales"); }, roles: ["owner", "manager", "salesman"], add: { kind: "new-sale", person: null } },
  "/business/suppliers": { get title() { return t("Suppliers & buying"); }, roles: ["owner", "manager", "accounts"], add: { kind: "add-buying" } },
  "/business/cash": { get title() { return t("Cash & expenses"); }, roles: ["owner", "manager", "accounts"], add: { kind: "add-money" } },
  "/business/orders": { get title() { return t("Orders & price offers"); }, roles: ["owner", "manager", "salesman"], add: { kind: "add-order" } },
  "/business/places": { get title() { return t("Godown / branches"); }, roles: ["owner", "manager"], add: { kind: "add-place" } },
  "/business/given": { get title() { return t("Goods given to show"); }, roles: ["owner", "manager"], add: { kind: "give-goods" } },
  "/business/expiry": { get title() { return t("Expiry dates"); }, roles: [], add: { kind: "add" } },
  "/business/staff": { get title() { return t("Staff & salary"); }, roles: ["owner", "manager"], add: { kind: "person-form", person: null } },
  "/business/tax": { get title() { return t("Tax (GST)"); }, roles: [], add: { kind: "add" } },
  "/business/reports": { get title() { return t("Reports"); }, roles: [], add: { kind: "add" } },
  "/business/checks": { get title() { return t("Please check"); }, roles: [], add: { kind: "add" } },
  "/business/notices": { get title() { return t("Notifications"); }, roles: [], add: { kind: "add" } },
  "/business/notices/settings": { get title() { return t("Notification settings"); }, roles: [], add: { kind: "add" } },
  "/business/customers": { get title() { return t("Customers"); }, roles: ["owner", "manager", "salesman"], add: { kind: "customer-form", person: null } },
};

/** The chat in the address, or null on every other page. */
const chatIn = (pathname: string) => (pathname.startsWith(`${CHAT}/`) ? pathname.slice(CHAT.length + 1) : null);
/** Pages with an input at the bottom scroll by themselves. */
const ownScroll = (pathname: string) => pathname === HOME || pathname === CHAT || chatIn(pathname) !== null;

/** Everything under /business: who may see it, and its own sidebar. */
export default function BusinessFrame({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const state = useBusiness();
  const language = useLanguage();
  const away = state.status === "none" && pathname !== HOME && pathname !== SETUP;

  useEffect(() => {
    // a role can change, or end, while the page is open
    const refresh = () => void loadBusiness();
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  useEffect(() => {
    if (away) router.replace(HOME);
  }, [away, router]);

  let content: ReactNode;
  if (state.status === "error") content = <Problem message={state.message} />;
  else if (state.status === "loading" || away) content = <Loading />;
  else if (pathname === SETUP) content = children;
  else if (state.status === "none") content = <Intro />;
  else {
    content = (
      <Shell key={state.business.me.user_id} business={state.business} pathname={pathname}>
        {children}
      </Shell>
    );
  }
  return (
    <div key={language} className="ui chat-page relative flex h-dvh w-full overflow-hidden text-[14px] text-text max-lg:[background:var(--m-page)]">
      {content}
    </div>
  );
}

function Shell({ business, pathname, children }: { business: MyBusiness; pathname: string; children: ReactNode }) {
  const phone = useIsPhone();
  const items = businessNav(business.me.role, business.shop.sections);
  // a form belongs to the page it was opened on
  useEffect(() => closeDialog, [pathname]);
  return (
    <>
      {phone ? (
        <PhoneShell business={business} items={items} pathname={pathname}>
          {children}
        </PhoneShell>
      ) : (
        <>
          <Sidebar business={business} items={items} pathname={pathname} />
          {ownScroll(pathname) ? (
            <main className="flex min-w-0 flex-1 flex-col">{children}</main>
          ) : (
            <main className="chat-scrollbar min-w-0 flex-1 overflow-y-auto">
              <div className="mx-auto flex min-h-full w-full max-w-[920px] flex-col gap-[18px] px-6 py-[30px]">{children}</div>
            </main>
          )}
        </>
      )}
      <BellWork business={business} />
      <BusinessDialogs business={business} overInput={ownScroll(pathname)} />
    </>
  );
}

function Sidebar({ business, items, pathname }: { business: MyBusiness; items: NavItem[]; pathname: string }) {
  const router = useRouter();
  const { shop, me } = business;
  const openId = chatIn(pathname);
  const listed = useChatList()?.rows.some((chat) => chat.id === openId) ?? false;
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const newChatOn = pathname === CHAT || (openId !== null && !listed);
  return (
    <aside
      // as wide as the sidebar of the normal chat, so both chats stand at the same place
      className="ui-side ui-side-edge z-20 flex h-full w-[300px] shrink-0 flex-col gap-0.5 px-2.5 pb-3 pt-4"
      style={{ background: "var(--side)" }}
    >
      <div className="mb-3 ml-2 mr-1 flex shrink-0 items-center justify-between">
        <Link href={HOME} className="ui-focus w-fit rounded">
          <BusinessLogo size={24} />
        </Link>
        <Bell />
      </div>
      <nav aria-label={t("Business")} className="chat-scrollbar flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        <Link href={CHAT} aria-current={newChatOn ? "page" : undefined} className={`ui-it ${newChatOn ? "is-on" : ""}`}>
          <Icon name="compose" size={17} strokeWidth={1.5} />
          {t("New chat")}
        </Link>
        {items.map((item) => {
          const on = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={on ? "page" : undefined}
              className={`ui-it ${on ? "is-on" : ""}`}
            >
              <Icon name={item.icon} size={17} strokeWidth={1.5} />
              {item.label}
            </Link>
          );
        })}
        <SidebarChats
          openId={openId}
          onDelete={(chat) => setConfirm(deleteState(chat, () => chat.id === openId && router.replace(CHAT)))}
        />
      </nav>
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
      <AccountMenu name={shop.name} role={me.role} />
    </aside>
  );
}

function PhoneShell({
  business,
  items,
  pathname,
  children,
}: {
  business: MyBusiness;
  items: NavItem[];
  pathname: string;
  children: ReactNode;
}) {
  const router = useRouter();
  // each holds the page it was opened on, so it is closed on the next page
  const [moreOn, setMoreOn] = useState<string | null>(null);
  const [drawerOn, setDrawerOn] = useState<string | null>(null);
  const [searchOn, setSearchOn] = useState<string | null>(null);
  const closeDrawer = useCallback(() => setDrawerOn(null), []);
  // and it stays closed when the back button leads to its page again
  const [shownPage, setShownPage] = useState(pathname);
  if (shownPage !== pathname) {
    setShownPage(pathname);
    setMoreOn(null);
    setDrawerOn(null);
    setSearchOn(null);
  }
  const row = phoneNav(items);
  const rest = items.filter((item) => !row.includes(item));
  const more = moreOn === pathname;
  const openId = chatIn(pathname);
  const inChat = openId !== null || pathname === CHAT;
  // the page is one of those under the three dots
  const elsewhere = rest.some((item) => item.href === pathname);
  const account = pathname === ACCOUNT;
  const pill = (on: boolean) => ({
    color: on ? "var(--m-nav-on-text)" : "var(--m-nav)",
    background: on ? "var(--m-nav-on)" : undefined,
  });
  const cell = "ui-focus grid flex-1 place-items-center rounded-[24px] transition-colors duration-150 ease-out";
  const openMore = () => setMoreOn(pathname);
  const list = LISTS[pathname];
  const mainRef = useRef<HTMLElement>(null);
  const before = useRef(pathname);

  // the pages of the shop are ready before somebody presses, so a press opens the right page at once
  const hrefs = [CHAT, ...items.map((item) => item.href)].join(" ");
  useEffect(() => {
    for (const href of hrefs.split(" ")) router.prefetch(href);
  }, [router, hrefs]);

  // the new page comes in lightly; a chat asked just now grows by itself
  useLayoutEffect(() => {
    if (before.current === pathname) return;
    before.current = pathname;
    const asked = chatIn(pathname);
    if (asked !== null && justAsked(asked)) return;
    enterAgain(mainRef.current);
  }, [pathname]);

  return (
    <div className="m-panel m-page m-above-keyboard absolute inset-0 overflow-hidden text-[15px]">
      <MobileBar>
        <RoundButton icon="menu" label={t("Open sidebar")} onClick={() => setDrawerOn(pathname)} />
        {!account && (
          <>
            <div className="ml-1 min-w-0 flex-1">
              {list !== undefined ? (
                <p className="truncate font-semibold">{list.title}</p>
              ) : (
                <>
                  {inChat ? <ChatTitle id={openId} /> : <p className="truncate font-semibold">{business.shop.name}</p>}
                  <p className="mt-0.5 truncate text-[12.5px] text-text-secondary">
                    {inChat ? business.shop.name : ROLE_LABEL[business.me.role]}
                  </p>
                </>
              )}
            </div>
            {!inChat && <Bell phone />}
            {list?.roles.includes(business.me.role) ? (
              <RoundButton icon="plus" label={t("Add")} onClick={() => openDialog(list.add)} />
            ) : (
              pathname !== CHAT && <RoundButton icon="compose" label={t("New chat")} size={19} onClick={() => router.push(CHAT)} />
            )}
          </>
        )}
      </MobileBar>
      <main ref={mainRef} className={account ? "absolute inset-x-0 bottom-0 top-[calc(var(--m-top)+44px)]" : "m-sheet"}>
        {ownScroll(pathname) ? (
          children
        ) : account ? (
          <div className="chat-scrollbar h-full overflow-y-auto overflow-x-hidden overscroll-contain pb-[100px] pt-3"><div data-enter="">{children}</div></div>
        ) : (
          <div
            className="chat-scrollbar h-full overflow-y-auto overflow-x-hidden overscroll-contain"
            style={{ maskImage: "linear-gradient(to top, transparent 70px, #000 84px)" }}
          >
            <div data-enter="" className="flex min-h-full flex-col gap-3.5 px-[18px] pb-[100px] pt-[22px]">
              {pathname === SHOP_SETTINGS && <BackRow label={t("Back")} className="-mb-1.5 -mt-3" onClick={() => router.push(ACCOUNT)} />}
              {children}
            </div>
          </div>
        )}
      </main>
      <nav aria-label={t("Pages")} className="m-nav absolute inset-x-7 bottom-6 z-[3] flex h-[46px]">
        {row.map((item) => {
          const on = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              aria-current={on ? "page" : undefined}
              className={cell}
              style={pill(on)}
            >
              <PillIcon page={item.href} on={on} />
            </Link>
          );
        })}
        <button type="button" aria-label={t("More")} aria-haspopup="dialog" onClick={openMore} className={cell} style={pill(elsewhere)}>
          <PillIcon page="more" on={elsewhere} />
        </button>
      </nav>
      <BusinessDialog open={more} title={t("More")} onClose={() => setMoreOn(null)}>
        {rest.length > 0 && (
          <div className={`${BOX} shrink-0`}>
            {rest.map((item) => (
              <Row
                key={item.href}
                href={item.href}
                left={<IconBox name={item.icon} />}
                title={item.label}
                // the sheet goes when the page is there
                onClick={item.href === pathname ? () => setMoreOn(null) : undefined}
              />
            ))}
          </div>
        )}
        <div className={`${BOX} shrink-0`}>
          <Row href="/new" left={<IconBox name="chevronLeft" />} title={t("Back to dYna")} />
        </div>
      </BusinessDialog>
      <PhoneDrawer open={drawerOn === pathname} label={t("Recent chats")} onClose={closeDrawer}>
        <BusinessSidebar
          openId={openId}
          onSearch={() => {
            closeDrawer();
            setSearchOn(pathname);
          }}
          onClose={closeDrawer}
        />
      </PhoneDrawer>
      <ChatSearch open={searchOn === pathname} onMenu={() => setDrawerOn(pathname)} onClose={() => setSearchOn(null)} />
    </div>
  );
}

function ChatTitle({ id }: { id: string | null }) {
  const { title } = useChat(id ?? "");
  return <p className="truncate font-semibold">{id === null ? t("New chat") : title || t("Chat")}</p>;
}

function Loading() {
  return (
    <>
      {/* a phone: the page as it will stand, only without its content */}
      <div className="m-page absolute inset-0 lg:hidden">
        <MobileBar>
          <RoundButton icon="menu" label={t("Open sidebar")} />
        </MobileBar>
        <div className="m-sheet" />
      </div>
      <LoadingLines />
    </>
  );
}

function LoadingLines() {
  return (
    <div role="status" aria-label={t("Loading")} className="relative m-auto w-full max-w-[520px] px-6">
      <DelayedSkeleton>
        <div className="flex flex-col gap-3.5">
          <Skeleton className="h-7 w-1/2" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="mt-3 h-[180px] w-full !rounded-[14px]" />
        </div>
      </DelayedSkeleton>
    </div>
  );
}

function Problem({ message }: { message: string }) {
  return (
    <main className="m-auto flex max-w-[420px] flex-col items-center gap-4 px-6 text-center">
      <BusinessLogo size={26} />
      <p role="alert" className="text-[15px] leading-[1.5] text-text-secondary">
        {message}
      </p>
      <div className="flex gap-2.5">
        <Link href="/new" className={GHOST_BTN}>
          {t("Back to dYna")}
        </Link>
        <button type="button" onClick={retryBusiness} className={MAIN_BTN}>
          {t("Try again")}
        </button>
      </div>
    </main>
  );
}
