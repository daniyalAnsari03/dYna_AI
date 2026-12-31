/**
 * The Android app of dYna AI shows this site. Capacitor puts its bridge on the
 * page there; in a normal browser there is none and everything stays as it was.
 */
type Plugins = {
  App?: {
    addListener: ((event: "appUrlOpen", run: (event: { url: string }) => void) => { remove: () => unknown }) &
      ((event: "backButton", run: (event: { canGoBack: boolean }) => void) => { remove: () => unknown });
  };
  Browser?: { open: (options: { url: string }) => Promise<void> };
  Filesystem?: { writeFile: (options: { path: string; data: string; directory: "CACHE" }) => Promise<{ uri: string }> };
  /** our own part of the Android app (mobile/) */
  DynaApp?: { theme: (options: { theme: string }) => Promise<void> };
  Share?: { share: (options: { title: string; files: string[] }) => Promise<unknown> };
};
type NativeWindow = {
  Capacitor?: { isNativePlatform?: () => boolean; Plugins?: Plugins };
};

const native = (): NativeWindow => (typeof window === "undefined" ? {} : (window as unknown as NativeWindow));
const plugins = (): Plugins => native().Capacitor?.Plugins ?? {};

export const inApp = (): boolean => native().Capacitor?.isNativePlatform?.() === true;
/** Where a person lands after the login. */
export const firstPage = (): string => (inApp() ? "/start" : "/new");

/** The colours around the page and of the opening follow Appearance. */
export function tellAppTheme(theme: string): void {
  // only the colour of the edges depends on it
  plugins().DynaApp?.theme({ theme }).catch(() => undefined);
}

/** Google does not allow its login inside an app page, so it opens in the browser. */
export async function openLogin(url: string): Promise<void> {
  const { Browser } = plugins();
  if (Browser === undefined) window.location.assign(url);
  else await Browser.open({ url });
}

/** Where Google or GitHub sends the person after the login. The mark says that the app waits for it, not the browser. */
export const returnAddress = (origin: string): string => `${origin}/auth/callback${inApp() ? "?app=1" : ""}`;

/** The address in this app for the way back from the login, or null for any other address. */
export function loginReturn(address: string, origin: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.pathname !== "/auth/callback") return null;
  url.searchParams.delete("app");
  url.searchParams.set("next", "/start");
  return `${url.pathname}${url.search}`;
}

/** Runs when the browser gives the login back to the app. */
export function onLoginReturn(run: (path: string) => void): () => void {
  // a phone can give the same address twice; the second one would break off the first, and a code counts only once
  let before = "";
  const listener = inApp()
    ? plugins().App?.addListener("appUrlOpen", ({ url }) => {
        const path = loginReturn(url, window.location.origin);
        if (path === null || path === before) return;
        before = path;
        run(path);
      })
    : undefined;
  return () => void listener?.remove();
}

/** Runs when the back button of the phone is pressed in the Android app; the app then does nothing by itself. */
export function onPhoneBack(run: (canGoBack: boolean) => void): () => void {
  const listener = inApp() ? plugins().App?.addListener("backButton", ({ canGoBack }) => run(canGoBack)) : undefined;
  return () => void listener?.remove();
}

/** A name every phone can store. */
export const safeName = (name: string): string => name.replace(/[\s\\/:*?"<>|\u0000-\u001f]+/g, " ").trim() || "file";

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error("file not readable"));
    reader.readAsDataURL(blob);
  });

/** Whether this phone or browser can give a PDF to another app. */
export function canShareFiles(): boolean {
  if (inApp()) return plugins().Share !== undefined && plugins().Filesystem !== undefined;
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
  return navigator.canShare({ files: [new File(["x"], "bill.pdf", { type: "application/pdf" })] });
}

/** Opens the share sheet. "again": the browser wants a new press, because the file took too long. */
export async function shareFile(file: File): Promise<"done" | "again"> {
  if (inApp()) {
    await saveFile(file, file.name);
    return "done";
  }
  try {
    await navigator.share({ files: [file], title: file.name });
  } catch (reason) {
    const name = (reason as Error | undefined)?.name;
    if (name === "NotAllowedError") return "again";
    // closing the sheet is not a mistake
    if (name !== "AbortError") throw reason;
  }
  return "done";
}

/** Saves a file: a browser downloads it, the app opens the phone's share sheet (save, WhatsApp, print). */
export async function saveFile(blob: Blob, name: string): Promise<void> {
  const { Filesystem, Share } = plugins();
  if (inApp() && Filesystem !== undefined && Share !== undefined) {
    const { uri } = await Filesystem.writeFile({ path: safeName(name), data: await base64(blob), directory: "CACHE" });
    try {
      await Share.share({ title: name, files: [uri] });
    } catch (reason) {
      // closing the sheet is not a mistake
      if (!/cancel/i.test(String((reason as Error)?.message))) throw reason;
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
