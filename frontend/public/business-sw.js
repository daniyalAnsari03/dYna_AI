// dYna Business on this phone or browser: shows a message, and opens its page on a tap. It keeps nothing.
const HOME = "/business";
const own = (link) => (typeof link === "string" && /^\/business(?:[/?]|$)/.test(link) ? link : HOME);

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
    self.registration.showNotification(message.title || "dYna Business", {
      body: message.body || "",
      icon: "/business-icon-192.png",
      badge: "/business-badge.png",
      tag,
      renotify: true,
      data: { link: own(message.link) },
    }),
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
