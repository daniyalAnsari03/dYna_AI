import { LAST_OLD } from "@/oldBrowsers/versions";

/**
 * The way back from the Google or GitHub login into the Android app.
 *
 * The login page of Google opens in a Chrome tab. A phone should give our address behind it to the app by itself. Where it
 * does not, the tab opens the address, and it can never finish: what the login needs is kept in the app. Then this page
 * hands it over. It names the app, so the phone does not have to know that the address belongs to it.
 */
const APP = "app.vercel.dyna_ai";

const agent = (text: string | null) => ({
  android: /Android/.test(text ?? ""),
  app: /; wv\)/.test(text ?? ""),
  version: Number(/Chrome\/(\d+)/.exec(text ?? "")?.[1] ?? 0),
});

/**
 * marked: the app itself asked for this login (nativeApp.ts puts the mark on the address). Then the tab never tries to finish
 * it, also when the same Chrome still keeps something of an earlier login of its own. Without the mark that is the only sign.
 */
export const belongsToApp = (userAgent: string | null, cookies: readonly string[], marked = false): boolean => {
  const { android, app } = agent(userAgent);
  return !app && (marked || (android && !cookies.some((name) => name.includes("code-verifier"))));
};
/** Under some old WebViews the app loads a page itself and loses the cookies of a redirect; those of a page it keeps. */
export const needsPage = (userAgent: string | null): boolean => {
  const { app, version } = agent(userAgent);
  return app && version > 0 && version <= LAST_OLD;
};

const escaped = (text: string) => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
const inScript = (text: string) => JSON.stringify(text).replace(/</g, "\\u003c");

/** Without a code the login was not finished at Google; the app then shows its login page again. */
export function appAddress(baseUrl: string, code: string | null): string {
  const { host } = new URL(baseUrl);
  const back = encodeURIComponent(`${baseUrl}/login`);
  return `intent://${host}/auth/callback${code === null ? "" : `?code=${encodeURIComponent(code)}`}#Intent;scheme=https;package=${APP};S.browser_fallback_url=${back};end`;
}

const page = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>dYna AI</title><style>
body{margin:0;padding:72px 24px 40px;background:#0b0b0b;color:#f0efec;font:16px/1.5 sans-serif;text-align:center}
.soft{color:#a3a29d}.go{display:inline-block;margin:26px 0;padding:13px 34px;border-radius:25px;background:#f0efec;color:#0b0b0b;font-weight:bold;text-decoration:none}
.light{background:#fff;color:#191919}.light .soft{color:#5f5e5a}.light .go{background:#191919;color:#fff}p{margin:0 0 10px}h1{margin:0 0 10px;font-size:22px}
</style></head><body><script>try{if(localStorage.getItem("taskforce-theme")==="light")document.body.className="light"}catch(e){}</script>${body}</body></html>`;

/** Tries it at once; a phone that wants a press first gets the button. */
export function backToApp(baseUrl: string, code: string | null): string {
  const address = appAddress(baseUrl, code);
  return page(`<h1>One more step</h1><p>Press the button to finish your login in the dYna app.</p><p class="soft">Login poora karne ke liye button dabayen.</p><a class="go" href="${escaped(address)}">Open the dYna app</a><p><a class="soft" href="/login">Use dYna in the browser</a></p><script>location.href=${inScript(address)}</script>`);
}
export const goOn = (next: string): string => page(`<script>location.replace(${inScript(next)})</script><a class="go" href="${escaped(next)}">Open dYna</a>`);
