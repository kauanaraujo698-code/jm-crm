// Só mostra as notificações. Não guarda páginas nem dados.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => { let d = {}; try { d = e.data.json(); } catch {} e.waitUntil(self.registration.showNotification(d.titulo || "Gestão JM", { body: d.texto || "", tag: d.tag, icon: "icone-192.png", badge: "icone-192.png", data: { pagina: /^[a-z]+$/.test(d.pagina || "") ? d.pagina : "painel" } })); });
self.addEventListener("notificationclick", e => { e.notification.close(); const u = new URL("index.html#" + e.notification.data.pagina, self.registration.scope).href; e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(l => { const c = l.find(c => c.url.startsWith(self.registration.scope) && !/imoveis\.html|cliente\.html/.test(c.url)); return c ? c.focus().then(c => c.navigate(u)) : self.clients.openWindow(u); })); });
