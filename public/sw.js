self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function saveFiles(files) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("drey-share", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("files", { autoIncrement: true });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("files", "readwrite");
      const store = tx.objectStore("files");
      store.clear();
      for (const f of files) store.add(f);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
  });
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(
      (async () => {
        const form = await event.request.formData();
        const files = form.getAll("files").filter((f) => typeof f !== "string");
        await saveFiles(files);
        return Response.redirect("/share-target", 303);
      })(),
    );
  }
});
