/*
  Service worker: makes Consilium installable as a phone app and shows its
  notifications. It does not cache the app (it always loads fresh).
*/
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function () { /* network as normal */ });

self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Consilium", {
    body: d.body || "",
    icon: "icons/icon-192.png",
    badge: "icons/badge-96.png",
    tag: d.tag || "consilium",
    renotify: false,
    silent: true, // gentle: no sound or buzz where the phone allows
    data: { url: d.url || "#/cards" }
  }));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var target = new URL("./" + (e.notification.data && e.notification.data.url || "#/cards"), self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].url.indexOf(self.registration.scope) === 0 && "focus" in list[i]) {
        list[i].navigate(target);
        return list[i].focus();
      }
    }
    return self.clients.openWindow(target);
  }));
});
