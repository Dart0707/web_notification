self.addEventListener("push", (event) => {
  let data = {};

  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: "You have a new notification." };
  }

  const title = typeof data.title === "string" ? data.title : "Push Lab";
  const body =
    typeof data.body === "string"
      ? data.body
      : "You have a new notification.";
  const url = typeof data.url === "string" ? data.url : "/";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icon.svg",
      badge: "/icon.svg",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const requestedPath = event.notification.data?.url;
  const target = new URL(
    typeof requestedPath === "string" && requestedPath.startsWith("/")
      ? requestedPath
      : "/",
    self.location.origin,
  );
  const targetUrl =
    target.origin === self.location.origin ? target.href : self.location.origin;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(
      (windowClients) => {
        for (const client of windowClients) {
          if ("focus" in client) {
            client.navigate(targetUrl);
            return client.focus();
          }
        }

        return self.clients.openWindow(targetUrl);
      },
    ),
  );
});
