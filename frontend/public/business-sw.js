// dYna Business on this phone or browser: shows a message, and opens its page on a tap. It keeps nothing.
const HOME = "/business";
const own = (link) => (typeof link === "string" && /^\/business(?:[/?]|$)/.test(link) ? link : HOME);

/** The person's own language: lib/businessWords.ts keeps the words here. No words: English, as the message came. */
async function wordsHere() {
  try {
    const kept = await (await self.caches.open("dyna-business-words")).match("/words");
    return kept ? await kept.json() : null;
  } catch {
    return null;
  }
}
const FIGURE = /^(?:[A-Z]{2,3}|Rs|[$€£₹৳])?\s?[-+]?\d/u;
/** The same rules as lib/businessServerWords.ts, as far as a notification needs them; tests/businessLanguage.test.ts compares both. */
function sayer(words) {
  const fixed = (text) => text.replace(/\{\}/g, "").length;
  const forms = Object.keys(words)
    .filter((from) => from.includes("{}"))
    .sort((a, b) => fixed(b) - fixed(a))
    .map((from) => ({
      form: new RegExp(`^${from.split("{}").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("([^]+?)")}$`, "u"),
      to: words[from], loose: from.startsWith("{}"), little: fixed(from) < 6, whole: /[.?]$/.test(from) || from.includes(", "),
    }));
  const byForm = (text, careful, whole) => {
    for (const one of forms) {
      if (one.whole !== whole || (one.little && (text.length > 60 || /[.?!] /.test(text)))) continue;
      const found = one.form.exec(text);
      if (!found || (careful && one.loose && !FIGURE.test(found[1]))) continue;
      const values = found.slice(1).map(inside);
      let next = 0;
      return one.to.replace(/\{(\d*)\}/g, (_, place) => values[place === "" ? next++ : Number(place) - 1] ?? "");
    }
    return null;
  };
  const inside = (value) => {
    const parts = value.split(", ");
    if (parts.length > 1 && parts.every((part) => FIGURE.test(part))) return parts.map(inside).join(", ");
    if (FIGURE.test(value)) return byForm(value, true, false) ?? value;
    return /^\p{Ll}/u.test(value) ? (words[value] ?? value) : value;
  };
  return (text) => {
    const whole = (part) => words[part] ?? byForm(part, false, true) ?? byForm(part, false, false);
    return whole(text) ?? text.split(/(?<=[.?]) (?=\p{L})/u).map((part) => whole(part) ?? part).join(" ");
  };
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    // an empty message still has to be shown
  }
  const tag = typeof message.tag === "string" ? message.tag : "news";
  event.waitUntil(
    (async () => {
      let title = message.title || "dYna Business";
      let body = message.body || "";
      try {
        const words = await wordsHere();
        if (words) [title, body] = [title, body].map(sayer(words));
      } catch {
        // the message itself matters more than its language
      }
      await self.registration.showNotification(title, {
        body,
        icon: "/business-icon-192.png",
        badge: "/business-badge.png",
        tag,
        renotify: true,
        data: { link: own(message.link) },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = own(event.notification.data && event.notification.data.link);
  event.waitUntil(
    (async () => {
      const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = pages.find((page) => /^\/business(?:\/|$)/.test(new URL(page.url).pathname));
      if (open) {
        await open.focus();
        open.postMessage({ type: "dyna-business-open", link });
      } else {
        await self.clients.openWindow(link);
      }
    })(),
  );
});
