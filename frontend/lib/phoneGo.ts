import { PHONE_QUERY } from "./useIsPhone";

export const onPhone = (): boolean => window.matchMedia(PHONE_QUERY).matches;

/** Whether this address leads to another page than the one that is open; ?run=… of the chat is the same page. */
export const leavesPage = (href: string): boolean => new URL(href, window.location.href).pathname !== window.location.pathname;

/**
 * Opens a chat of dYna. On a phone the chat page is already here when another of its chats is open, so it changes at
 * once, without asking the server for the same page again.
 */
export function openChatAt(router: { push: (href: string) => void }, href: string): void {
  if (!onPhone() || leavesPage(href)) router.push(href);
  else if (`${window.location.pathname}${window.location.search}` !== href) window.history.pushState(null, "", href);
}
