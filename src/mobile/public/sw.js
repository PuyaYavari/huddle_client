// The phone app's service worker (client 0007 decisions 3, 4): shows the hub's notifications and
// opens the matching place when one is tapped. Nothing is cached: the app needs the hub anyway,
// and a fresh page each time is how it updates (decision 4 of product 0005 / 18).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let p = {};
  try {
    p = e.data ? e.data.json() : {};
  } catch {
    p = { title: "Huddle", body: e.data ? e.data.text() : "" };
  }
  const target = [p.kind || "questions", p.projectId || "", p.topicId || ""].join(":").replace(/:+$/, "");
  e.waitUntil(
    self.registration.showNotification(p.title || "Huddle", {
      body: p.body || "",
      icon: "icon-192.png",
      badge: "icon-192.png",
      tag: `${p.kind || "huddle"}:${p.projectId || ""}`,
      renotify: true,
      data: { target },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.target) || "questions";
  e.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = all.find((c) => new URL(c.url).pathname.startsWith(new URL(self.registration.scope).pathname));
      if (open) {
        open.postMessage({ open: target });
        return open.focus();
      }
      return self.clients.openWindow(`${self.registration.scope}#open=${encodeURIComponent(target)}`);
    })(),
  );
});
