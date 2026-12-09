const PENDING_NAV_CACHE = "akno-pending-nav"
const PENDING_NAV_KEY = "/__pending-nav"

self.addEventListener("install", () => {
  self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim())
})

async function stashPendingNav(url) {
  const cache = await caches.open(PENDING_NAV_CACHE)
  await cache.put(
    new Request(PENDING_NAV_KEY),
    new Response(JSON.stringify({ url, at: Date.now() }), {
      headers: { "Content-Type": "application/json" },
    }),
  )
}

self.addEventListener("push", (event) => {
  let payload = { title: "Akno", body: "", url: "/", tag: "akno" }
  try {
    if (event.data) payload = { ...payload, ...event.data.json() }
  } catch {
    /* ignore */
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || "Akno", {
      body: payload.body || "",
      icon: payload.icon || "/icons/icon-192.png",
      tag: payload.tag || "akno",
      badge: payload.badge,
      data: { url: payload.url || "/" },
    }),
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const url = event.notification.data?.url || "/"
  event.waitUntil(
    stashPendingNav(url).then(() =>
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          if (client.url.startsWith(self.location.origin)) {
            client.postMessage({ type: "akno-navigate", url })
            if ("focus" in client) return client.focus()
          }
        }
        if (self.clients.openWindow) return self.clients.openWindow(url)
      }),
    ),
  )
})