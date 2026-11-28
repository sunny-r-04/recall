// In-page mock of the claude.ai artifact runtime (db + downloads).
// Injected with page.addInitScript before the app loads.
// Tests pre-set window.__seedDocs = { "decks/java": {...}, "meta/app": {...} }.
(() => {
  const store = new Map(); // full doc path -> plain object
  const listeners = []; // {kind:'doc'|'col', path, next}
  const writes = []; // {op, path, data}
  window.__mockdb = { store, writes, listeners };

  function snapMeta() { return { fromCache: false, hasPendingWrites: false }; }
  function docSnap(path) {
    const id = path.split("/").pop();
    const d = store.get(path);
    return { id, exists: d !== undefined, data: () => (d === undefined ? undefined : JSON.parse(JSON.stringify(d))), metadata: snapMeta() };
  }
  function colSnap(colPath) {
    const prefix = colPath + "/";
    const docs = [];
    for (const p of [...store.keys()].sort()) {
      if (p.startsWith(prefix) && !p.slice(prefix.length).includes("/")) docs.push(docSnap(p));
    }
    return { docs, size: docs.length, empty: !docs.length, docChanges: () => docs.map((doc, i) => ({ type: "added", doc, oldIndex: -1, newIndex: i })), metadata: snapMeta() };
  }
  function fire(changedPath) {
    const col = changedPath.split("/").slice(0, -1).join("/");
    for (const l of listeners) {
      if (l.kind === "doc" && l.path === changedPath) queueMicrotask(() => l.next(docSnap(l.path)));
      if (l.kind === "col" && l.path === col) queueMicrotask(() => l.next(colSnap(l.path)));
    }
  }
  function docRef(path) {
    return {
      id: path.split("/").pop(),
      path,
      async get() { return docSnap(path); },
      async set(data) { writes.push({ op: "set", path, data: JSON.parse(JSON.stringify(data)) }); store.set(path, JSON.parse(JSON.stringify(data))); fire(path); },
      async update(data) {
        if (!store.has(path)) { const e = new Error("missing"); e.code = "invalid_argument"; throw e; }
        writes.push({ op: "update", path, data });
        store.set(path, Object.assign({}, store.get(path), JSON.parse(JSON.stringify(data)))); fire(path);
      },
      async delete() { writes.push({ op: "delete", path }); store.delete(path); fire(path); },
      onSnapshot(next) { const l = { kind: "doc", path, next }; listeners.push(l); queueMicrotask(() => next(docSnap(path))); return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); }; },
      collection(sub) { return colRef(path + "/" + sub); },
    };
  }
  function colRef(path) {
    return {
      path,
      doc(id) { return docRef(path + "/" + (id || "auto" + Math.random().toString(36).slice(2))); },
      async get() { return colSnap(path); },
      onSnapshot(next) { const l = { kind: "col", path, next }; listeners.push(l); queueMicrotask(() => next(colSnap(path))); return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); }; },
      where() { return this; }, orderBy() { return this; }, limit() { return this; },
    };
  }

  for (const [p, d] of Object.entries(window.__seedDocs || {})) store.set(p, d);

  window.__downloadsSaved = [];
  window.claude = {
    use: async (name) => {
      if (name === "db") return { doc: docRef, collection: colRef };
      if (name === "downloads") return { save: async (o) => { window.__downloadsSaved.push(o); } };
      return null;
    },
  };
})();
