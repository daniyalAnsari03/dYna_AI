/**
 * The Android app of dYna AI shows this site. Capacitor puts its bridge on the
 * page there; in a normal browser there is none and everything stays as it was.
 */
type Plugins = {
  App?: { addListener: (event: "appUrlOpen", run: (event: { url: string }) => void) => { remove: () => unknown } };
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

/** The address in this app for the way back from the login, or null for any other address. */
export function loginReturn(address: string, origin: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.pathname !== "/auth/callback") return null;
  url.searchParams.set("next", "/start");
  return `${url.pathname}${url.search}`;
}

/** Runs when the browser gives the login back to the app. */
export function onLoginReturn(run: (path: string) => void): () => void {
  const listener = inApp()
    ? plugins().App?.addListener("appUrlOpen", ({ url }) => {
        const path = loginReturn(url, window.location.origin);
        if (path !== null) run(path);
      })
    : undefined;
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
