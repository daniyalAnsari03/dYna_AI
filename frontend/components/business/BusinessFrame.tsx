"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { MobileBar, RoundButton } from "@/components/shell/MobilePage";
import PhoneDrawer from "@/components/shell/PhoneDrawer";
import Icon from "@/components/ui/icons";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import PopMenu from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { ACCOUNT, businessNav, phoneNav, ROLE_LABEL, type MyBusiness, type NavItem, type Role } from "@/lib/business";
import { useChat, useChatList } from "@/lib/businessChats";
import { closeDialog, openDialog, type BusinessDialogState } from "@/lib/businessDialogs";
import { loadBusiness, retryBusiness, useBusiness } from "@/lib/businessStore";
import { useIsPhone } from "@/lib/useIsPhone";
import { Bell, BellWork } from "./Bell";
import BusinessDialogs from "./BusinessDialogs";
import { deleteState, SidebarChats } from "./chatPages";
import Intro from "./Intro";
import { BusinessSidebar, ChatSearch } from "./PhoneMenu";
import { Avatar, BOX, BusinessDialog, BusinessLogo, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";

const HOME = "/business";
const SETUP = "/business/setup";
const CHAT = "/business/chat";
const SHOP_SETTINGS = "/business/settings";
/** Pages that name themselves on a phone, with what their "+" opens and for whom. */
const LISTS: Record<string, { title: string; roles: readonly Role[]; add: BusinessDialogState }> = {
  "/business/products": { title: "Products & stock", roles: ["owner", "manager"], add: { kind: "add" } },
  "/business/sales": { title: "Sales", roles: ["owner", "manager", "salesman"], add: { kind: "new-sale", person: null } },
  "/business/suppliers": { title: "Suppliers & buying", roles: ["owner", "manager", "accounts"], add: { kind: "add-buying" } },
  "/business/cash": { title: "Cash & expenses", roles: ["owner", "manager", "accounts"], add: { kind: "add-money" } },
  "/business/orders": { title: "Orders & price offers", roles: ["owner", "manager", "salesman"], add: { kind: "add-order" } },
  "/business/places": { title: "Godown / branches", roles: ["owner", "manager"], add: { kind: "add-place" } },
  "/business/given": { title: "Goods given to show", roles: ["owner", "manager"], add: { kind: "give-goods" } },
  "/business/expiry": { title: "Expiry dates", roles: [], add: { kind: "add" } },
  "/business/staff": { title: "Staff & salary", roles: ["owner", "manager"], add: { kind: "person-form", person: null } },
  "/business/tax": { title: "Tax (GST)", roles: [], add: { kind: "add" } },
  "/business/reports": { title: "Reports", roles: [], add: { kind: "add" } },
  "/business/checks": { title: "Please check", roles: [], add: { kind: "add" } },
  "/business/notices": { title: "Notifications", roles: [], add: { kind: "add" } },
  "/business/notices/settings": { title: "Notification settings", roles: [], add: { kind: "add" } },
  "/business/customers": { title: "Customers", roles: ["owner", "manager", "salesman"], add: { kind: "customer-form", person: null } },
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
    <div className="ui chat-page relative flex h-dvh w-full overflow-hidden text-[14px] text-text max-lg:[background:var(--m-page)]">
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
  const card = "mb-2 flex w-full shrink-0 items-center gap-2.5 rounded-[14px] border border-card-line bg-card px-2.5 py-2 text-left";
  const who = (
    <>
      <Avatar name={shop.name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{shop.name}</span>
        <span className="mt-0.5 block text-[12.5px] text-text-secondary">{ROLE_LABEL[me.role]}</span>
      </span>
    </>
  );
  return (
    <aside
      className="ui-side ui-side-edge z-20 flex h-full w-[260px] shrink-0 flex-col gap-0.5 px-2.5 pb-3 pt-4"
      style={{ background: "var(--side)" }}
    >
      <div className="mb-3 ml-2 mr-1 flex shrink-0 items-center justify-between">
        <Link href={HOME} className="ui-focus w-fit rounded">
          <BusinessLogo size={24} />
        </Link>
        <Bell />
      </div>
      {me.role === "owner" ? (
        <PopMenu
          label={`${shop.name}, menu`}
          align="start"
          width={238}
          triggerClassName={`ui-focus ${card}`}
          items={[
            {
              label: "Business settings",
              icon: <Icon name="gear" size={17} />,
              onSelect: () => router.push("/business/settings"),
            },
          ]}
        >
          {who}
          <Icon name="chevronDown" size={15} className="text-text-secondary" />
        </PopMenu>
      ) : (
        <div className={card}>{who}</div>
      )}
      <nav aria-label="Business" className="chat-scrollbar flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        <Link href={CHAT} aria-current={newChatOn ? "page" : undefined} className={`ui-it ${newChatOn ? "is-on" : ""}`}>
          <Icon name="compose" size={17} strokeWidth={1.5} />
          New chat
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
      <div className="shrink-0 border-t border-side-line pt-2">
        <Link href="/new" className="ui-it">
          <Icon name="chevronLeft" size={17} strokeWidth={1.5} />
          Back to dYna
        </Link>
      </div>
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

  return (
    <div className="m-panel m-page absolute inset-0 overflow-hidden text-[15px]">
      <MobileBar>
        {openId !== null || pathname === SHOP_SETTINGS ? (
          <RoundButton icon="back" label="Back" onClick={() => router.push(openId !== null ? CHAT : ACCOUNT)} />
        ) : (
          <RoundButton icon="menu" label="Open sidebar" onClick={() => setDrawerOn(pathname)} />
        )}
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
              <RoundButton icon="plus" label="Add" onClick={() => openDialog(list.add)} />
            ) : (
              pathname !== CHAT && <RoundButton icon="compose" label="New chat" size={19} onClick={() => router.push(CHAT)} />
            )}
          </>
        )}
      </MobileBar>
      <main className={account ? "absolute inset-x-0 bottom-0 top-[calc(var(--m-top)+44px)]" : "m-sheet"}>
        {ownScroll(pathname) ? (
          children
        ) : account ? (
          <div className="chat-scrollbar h-full overflow-y-auto overflow-x-hidden overscroll-contain pb-[100px] pt-3">{children}</div>
        ) : (
          <div
            className="chat-scrollbar flex h-full flex-col gap-3.5 overflow-y-auto overflow-x-hidden overscroll-contain px-[18px] pb-[100px] pt-[22px]"
            style={{ maskImage: "linear-gradient(to top, transparent 70px, #000 84px)" }}
          >
            {children}
          </div>
        )}
      </main>
      <nav aria-label="Pages" className="absolute inset-x-7 bottom-6 z-[3] flex h-[46px]">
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
              <Icon name={item.icon} size={25} strokeWidth={1.5} />
            </Link>
          );
        })}
        <button type="button" aria-label="More" aria-haspopup="dialog" onClick={openMore} className={cell} style={pill(elsewhere)}>
          <Icon name="dots" size={26} strokeWidth={2} />
        </button>
      </nav>
      <BusinessDialog open={more} title="More" onClose={() => setMoreOn(null)}>
        {rest.length > 0 && (
          <div className={`${BOX} shrink-0`}>
            {rest.map((item) => (
              <Row
                key={item.href}
                href={item.href}
                left={<IconBox name={item.icon} />}
                title={item.label}
                onClick={() => setMoreOn(null)}
              />
            ))}
          </div>
        )}
        <div className={`${BOX} shrink-0`}>
          <Row href="/new" left={<IconBox name="chevronLeft" />} title="Back to dYna" onClick={() => setMoreOn(null)} />
        </div>
      </BusinessDialog>
      <PhoneDrawer open={drawerOn === pathname} label="Recent chats" onClose={closeDrawer}>
        <BusinessSidebar
          openId={openId}
          onSearch={() => {
            closeDrawer();
            setSearchOn(pathname);
          }}
          onClose={closeDrawer}
        />
      </PhoneDrawer>
      <ChatSearch open={searchOn === pathname} onClose={() => setSearchOn(null)} />
    </div>
  );
}

function ChatTitle({ id }: { id: string | null }) {
  const { title } = useChat(id ?? "");
  return <p className="truncate font-semibold">{id === null ? "New chat" : title || "Chat"}</p>;
}

function Loading() {
  return (
    <div role="status" aria-label="Loading" className="m-auto w-full max-w-[520px] px-6">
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
          Back to dYna
        </Link>
        <button type="button" onClick={retryBusiness} className={MAIN_BTN}>
          Try again
        </button>
      </div>
    </main>
  );
}
