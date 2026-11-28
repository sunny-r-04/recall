// @ts-check
// Auth flows of the PWA, against a recording mock of the Firebase compat SDK
// (bootCloud skips loading the real SDK when window.firebase pre-exists).
const { test, expect } = require("@playwright/test");
const path = require("path");

const PAGE = "file:///" + path.join(__dirname, "..", "pwa", "index.html").replace(/\\/g, "/");

const FIREBASE_MOCK = `
  Object.defineProperty(window, "FIREBASE_CONFIG", { get: () => ({ projectId: "test" }), set: () => {} });
  window.__authCalls = [];
  let authCb = null;
  function fire(u) { authObj.currentUser = u; if (authCb) authCb(u); }
  const authObj = {
    currentUser: null,
    onAuthStateChanged(cb) { authCb = cb; setTimeout(() => cb(authObj.currentUser), 0); },
    isSignInWithEmailLink() { return false; },
    async signInWithEmailAndPassword(e, p) {
      window.__authCalls.push(["pw-signin", e, p]);
      if (window.__authDelay) await new Promise(r => setTimeout(r, window.__authDelay));
      if (p === "bad") { const err = new Error("bad pw"); err.code = "auth/wrong-password"; throw err; }
      fire({ email: e, isAnonymous: false, uid: "u-pw" });
    },
    async createUserWithEmailAndPassword(e, p) {
      window.__authCalls.push(["pw-create", e, p]);
      if (p.length < 6) { const err = new Error("weak"); err.code = "auth/weak-password"; throw err; }
      fire({ email: e, isAnonymous: false, uid: "u-new" });
    },
    async signInAnonymously() {
      window.__authCalls.push(["guest"]);
      fire({
        isAnonymous: true, uid: "u-guest",
        async linkWithCredential(cred) { window.__authCalls.push(["link-cred", cred.e]); authObj.currentUser.isAnonymous = false; authObj.currentUser.email = cred.e; },
        async linkWithPopup() { window.__authCalls.push(["link-popup"]); authObj.currentUser.isAnonymous = false; authObj.currentUser.email = "g@example.com"; },
      });
    },
    async sendSignInLinkToEmail(e, opts) { window.__authCalls.push(["magic", e, opts && opts.url]); },
    async sendPasswordResetEmail(e) { window.__authCalls.push(["reset", e]); },
    async signInWithPopup() { window.__authCalls.push(["google"]); fire({ email: "g@example.com", displayName: "G", isAnonymous: false, uid: "u-g" }); },
    async signOut() { window.__authCalls.push(["signout"]); fire(null); },
  };
  window.__cloudDecks = window.__cloudDecks || {}; // tests may preset via init script
  window.__fsWrites = [];
  const colListeners = [];
  function cloudSnap() {
    const e = Object.entries(window.__cloudDecks);
    return { empty: !e.length, forEach(cb) { e.forEach(([id, d]) => cb({ id, data: () => JSON.parse(JSON.stringify(d)) })); } };
  }
  function colMock(path) {
    return {
      doc: (id) => ({
        collection: (p) => colMock(path + "/" + id + "/" + p),
        set: async (data) => {
          window.__fsWrites.push([path + "/" + id, data && data.name]);
          if (path.endsWith("decks")) window.__cloudDecks[id] = data;
          if (path.endsWith("meta")) window.__cloudMeta = JSON.parse(JSON.stringify(data));
        },
        update: async (fields) => {
          window.__fsWrites.push(["update:" + path + "/" + id, Object.keys(fields)]);
          if (!path.endsWith("decks")) return;
          const doc = window.__cloudDecks[id];
          if (!doc) { const e = new Error("missing"); e.code = "not-found"; throw e; }
          for (const [k, v] of Object.entries(fields)) {
            const parts = k.split(".");
            let t = doc;
            for (let i = 0; i < parts.length - 1; i++) t = t[parts[i]] = t[parts[i]] || {};
            if (v && v.__deleteSentinel) delete t[parts[parts.length - 1]];
            else t[parts[parts.length - 1]] = JSON.parse(JSON.stringify(v));
          }
          colListeners.forEach(fn => fn(cloudSnap()));
        },
        delete: async () => {
          window.__fsWrites.push(["delete:" + path + "/" + id]);
          if (path.endsWith("decks")) { delete window.__cloudDecks[id]; colListeners.forEach(fn => fn(cloudSnap())); }
        },
        onSnapshot: (cb) => {
          if (path.endsWith("meta")) { cb({ exists: !!window.__cloudMeta, data: () => window.__cloudMeta }); return () => {}; }
          cb({ exists: false, data: () => null }); return () => {};
        },
      }),
      get: async () => (path.endsWith("decks") ? cloudSnap() : { empty: true, forEach() {} }),
      onSnapshot: (cb) => {
        if (path.endsWith("decks")) { colListeners.push(cb); cb(cloudSnap()); return () => { const i = colListeners.indexOf(cb); if (i >= 0) colListeners.splice(i, 1); }; }
        cb({ forEach() {} }); return () => {};
      },
    };
  }
  const dbMock = { enablePersistence: async () => {}, collection: colMock };
  window.firebase = {
    initializeApp() {},
    auth: Object.assign(() => authObj, {
      GoogleAuthProvider: class {},
      EmailAuthProvider: { credential: (e, p) => ({ e, p }) },
    }),
    firestore: Object.assign(() => dbMock, { FieldValue: { delete: () => ({ __deleteSentinel: true }) } }),
  };
`;

async function open(page) {
  await page.addInitScript(FIREBASE_MOCK);
  await page.goto(PAGE);
  await page.waitForTimeout(300); // let bootCloud + first auth callback settle
}

test("unsigned: banner offers sign in and dialog shows every provider", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await expect(page.locator("#dlg-auth")).toBeVisible();
  for (const id of ["au-google", "au-guest", "au-email", "au-pw", "au-signin", "au-create", "au-magic", "au-reset"]) {
    await expect(page.locator("#" + id)).toBeVisible();
  }
});

test("create account calls Firebase and closes the dialog", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.fill("#au-email", "new@example.com");
  await page.fill("#au-pw", "secret123");
  await page.click("#au-create");
  await expect(page.locator("#dlg-auth")).toBeHidden();
  const calls = await page.evaluate(() => window.__authCalls);
  expect(calls).toContainEqual(["pw-create", "new@example.com", "secret123"]);
});

test("wrong password shows a friendly error and keeps dialog open", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.fill("#au-email", "me@example.com");
  await page.fill("#au-pw", "bad");
  await page.click("#au-signin");
  await expect(page.locator("#au-err")).toContainText("Wrong password");
  await expect(page.locator("#dlg-auth")).toBeVisible();
});

test("weak password maps to its own message", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.fill("#au-email", "me@example.com");
  await page.fill("#au-pw", "abc");
  await page.click("#au-create");
  await expect(page.locator("#au-err")).toContainText("at least 6 characters");
});

test("magic link sends email, shows confirmation, remembers address", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.fill("#au-email", "link@example.com");
  await page.click("#au-magic");
  await expect(page.locator("#au-info")).toContainText("link sent");
  const calls = await page.evaluate(() => window.__authCalls);
  expect(calls.some(c => c[0] === "magic" && c[1] === "link@example.com")).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem("recall-auth-email"))).toBe("link@example.com");
});

test("password reset sends email and confirms", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.fill("#au-email", "me@example.com");
  await page.click("#au-reset");
  await expect(page.locator("#au-info")).toContainText("reset email sent");
});

test("google sign-in records call and settings shows account", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-google");
  await expect(page.locator("#dlg-auth")).toBeHidden();
  await page.locator("nav.top button[aria-label='Settings']").click();
  await expect(page.locator("#st-sync")).toContainText("Synced as g@example.com");
});

test("guest mode signs in anonymously and offers upgrade", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-guest");
  await expect(page.locator("#dlg-auth")).toBeHidden();
  await expect(page.locator(".notice", { hasText: "guest" })).toBeVisible();
  await page.getByRole("button", { name: "Create account" }).first().click();
  await expect(page.locator("#auth-title")).toHaveText("Create your account");
  // upgrade mode hides guest + signin + magic/reset
  await expect(page.locator("#au-guest")).toBeHidden();
  await expect(page.locator("#au-signin")).toBeHidden();
});

// ---------- auth gate ----------

test("signed-out visitors see only the sign-in gate, no app chrome", async ({ page }) => {
  await page.addInitScript(() => {
    try { localStorage.setItem("recall-pwa-v1", JSON.stringify({ decks: { java: { name: "Leftover", cards: {} } }, meta: {} })); } catch (e) {}
  });
  await open(page);
  await expect(page.locator("#gate")).toBeVisible();
  await expect(page.locator(".deck")).toHaveCount(0);
  await expect(page.locator("nav.tabs")).toBeHidden();
  await expect(page.locator(".fab-add")).toBeHidden();
  await expect(page.locator("nav.top")).toBeHidden();
});

test("home appears only after sign-in; sign-out returns to the gate", async ({ page }) => {
  await open(page);
  await page.locator("#gate button", { hasText: "Sign in" }).click();
  await page.click("#au-google");
  await expect(page.locator("#gate")).toHaveCount(0);
  await expect(page.locator("main h3", { hasText: "Welcome" })).toBeVisible(); // home content
  await page.locator("nav.top button[aria-label='Settings']").click();
  await page.locator("#st-sync button", { hasText: "Sign out" }).click();
  await expect(page.locator("#gate")).toBeVisible();
  await expect(page.locator(".deck")).toHaveCount(0);
});

test("gate offers guest entry that lands on home", async ({ page }) => {
  await open(page);
  await page.locator("#gate button", { hasText: "guest" }).click();
  await page.waitForTimeout(300);
  await expect(page.locator("#gate")).toHaveCount(0);
  const calls = await page.evaluate(() => window.__authCalls);
  expect(calls.some(c => c[0] === "guest")).toBe(true);
});

// ---------- form behavior ----------

test("Enter in the password field submits sign-in", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.fill("#au-email", "me@example.com");
  await page.fill("#au-pw", "secret123");
  await page.press("#au-pw", "Enter");
  await expect(page.locator("#dlg-auth")).toBeHidden();
  const calls = await page.evaluate(() => window.__authCalls);
  expect(calls).toContainEqual(["pw-signin", "me@example.com", "secret123"]);
});

test("buttons disable while a request is in flight; double-click fires once", async ({ page }) => {
  await page.addInitScript(() => { window.__authDelay = 400; });
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.fill("#au-email", "me@example.com");
  await page.fill("#au-pw", "secret123");
  await page.click("#au-signin");
  await expect(page.locator("#au-signin")).toBeDisabled();
  await page.click("#au-signin", { force: true }).catch(() => {});
  await page.waitForTimeout(600);
  const calls = await page.evaluate(() => window.__authCalls.filter(c => c[0] === "pw-signin"));
  expect(calls.length).toBe(1);
});

test("malformed email is rejected before any network call", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.fill("#au-email", "notanemail");
  await page.fill("#au-pw", "secret123");
  await page.click("#au-signin");
  await expect(page.locator("#au-err")).toContainText("email");
  const calls = await page.evaluate(() => window.__authCalls);
  expect(calls.length).toBe(0);
});

test("typing again clears a stale error", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.fill("#au-email", "me@example.com");
  await page.fill("#au-pw", "bad");
  await page.click("#au-signin");
  await expect(page.locator("#au-err")).toBeVisible();
  await page.fill("#au-pw", "better-pass");
  await expect(page.locator("#au-err")).toBeHidden();
});

// ---------- storage precision (DDIA/Firestore: small writes, no LWW clobber) ----------

function twoCardDeck() {
  const now = Date.now();
  return { deckA: { name: "A", cards: {
    c1: { f: "due now", b: "x", state: "review", ease: 2.5, ivl: 10, due: now - 60000, reps: 3, lapses: 0, step: 0, susp: false },
    c2: { f: "other card", b: "y", state: "review", ease: 2.5, ivl: 10, due: now + 999999999, reps: 3, lapses: 0, step: 0, susp: false },
  } } };
}

test("a review writes only that card as a field update, never the whole deck", async ({ page }) => {
  await page.addInitScript(d => { window.__cloudDecks = d; }, twoCardDeck());
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-google");
  await page.getByRole("button", { name: /Study everything due/ }).click();
  await page.getByRole("button", { name: "Show answer" }).click();
  await page.evaluate(() => { window.__fsWrites.length = 0; });
  await page.locator(".answers .got").click();
  await page.waitForTimeout(300);
  const writes = await page.evaluate(() => window.__fsWrites);
  const deckWrites = writes.filter(w => String(w[0]).includes("decks/deckA"));
  expect(deckWrites.length).toBe(1);
  expect(String(deckWrites[0][0])).toContain("update:");
  expect(deckWrites[0][1]).toEqual(["cards.c1"]); // only the reviewed card travels
});

test("concurrent per-card updates from two sources don't clobber each other", async ({ page }) => {
  await page.addInitScript(d => { window.__cloudDecks = d; }, twoCardDeck());
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-google");
  // this device reviews c1 while "another device" bumps c2 directly in the store
  await page.getByRole("button", { name: /Study everything due/ }).click();
  await page.getByRole("button", { name: "Show answer" }).click();
  await page.evaluate(() => { window.__cloudDecks.deckA.cards.c2.reps = 99; });
  await page.locator(".answers .got").click();
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => window.__cloudDecks.deckA.cards);
  expect(after.c1.reps).toBe(4);   // our review landed
  expect(after.c2.reps).toBe(99);  // the other device's change survived
});

test("deleting a card removes exactly that field from the cloud doc", async ({ page }) => {
  await page.addInitScript(d => { window.__cloudDecks = d; }, twoCardDeck());
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-google");
  await page.goto(page.url().split("#")[0] + "#decks");
  await page.click(".deck:has-text('A')");
  await page.click(".rowitem:has-text('other card')");
  await page.click("#ec-del"); await page.click("#ec-del");
  await page.waitForTimeout(300);
  const cards = await page.evaluate(() => Object.keys(window.__cloudDecks.deckA.cards));
  expect(cards).toEqual(["c1"]);
});

test("daily history is pruned so meta cannot grow unbounded", async ({ page }) => {
  const days = {};
  for (let i = 0; i < 500; i++) {
    const d = new Date(Date.now() - i * 86400000);
    days[d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0")] = 5;
  }
  await page.addInitScript(d => { window.__cloudDecks = d; }, twoCardDeck());
  await page.addInitScript(d => { window.__cloudMeta = { days: d, goal: 30, mode: "simple", newPerSession: 15 }; }, days);
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-google");
  await page.getByRole("button", { name: /Study everything due/ }).click();
  await page.getByRole("button", { name: "Show answer" }).click();
  await page.locator(".answers .got").click();
  await page.waitForTimeout(2200); // meta save debounce
  const kept = await page.evaluate(() => Object.keys((window.__cloudMeta && window.__cloudMeta.days) || {}).length);
  expect(kept).toBeLessThanOrEqual(400);
  expect(kept).toBeGreaterThan(300);
});

// ---------- erase all ----------

test("Erase all deletes every cloud deck after a confirming click and leaves the welcome state", async ({ page }) => {
  await page.addInitScript(() => {
    window.__cloudDecks = {
      old1: { name: "Old Java", cards: { c1: { f: "q", b: "a", state: "new", ease: 2.5, ivl: 0, due: 0, reps: 0, lapses: 0, step: 0, susp: false } } },
      old2: { name: "Old Spring", cards: {} },
    };
  });
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-google");
  await page.goto(page.url().split("#")[0] + "#decks");
  await expect(page.locator(".deck")).toHaveCount(2);
  await page.locator("nav.top button[aria-label='Settings']").click();
  await page.click("#st-erase");
  // first click only arms
  expect(await page.evaluate(() => Object.keys(window.__cloudDecks).length)).toBe(2);
  await expect(page.locator("#st-erase")).toContainText(/Really|permanently/i);
  await page.click("#st-erase");
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => Object.keys(window.__cloudDecks).length)).toBe(0);
  const deletes = await page.evaluate(() => window.__fsWrites.filter(w => String(w[0]).startsWith("delete:")));
  expect(deletes.length).toBeGreaterThanOrEqual(2);
  await expect(page.locator("main h3", { hasText: "Welcome" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("recall-pwa-v1"))).toBeNull();
});

// ---------- polish ----------

test("password visibility toggle flips the field type", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await expect(page.locator("#au-pw")).toHaveAttribute("type", "password");
  await page.click("#au-pw-eye");
  await expect(page.locator("#au-pw")).toHaveAttribute("type", "text");
  await page.click("#au-pw-eye");
  await expect(page.locator("#au-pw")).toHaveAttribute("type", "password");
});

test("inputs are label-linked with autocomplete hints", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await expect(page.locator("label[for='au-email']")).toBeVisible();
  await expect(page.locator("label[for='au-pw']")).toBeVisible();
  await expect(page.locator("#au-email")).toHaveAttribute("autocomplete", "email");
  await expect(page.locator("#au-pw")).toHaveAttribute("autocomplete", "current-password");
});

// ---------- safety & privacy ----------

test("sign-out clears the previous account's cards from the device", async ({ page }) => {
  await page.addInitScript(() => {
    window.__cloudDecks = { java: { name: "Cloud Java", cards: { c1: { f: "q", b: "a", state: "new", ease: 2.5, ivl: 0, due: 0, reps: 0, lapses: 0, step: 0, susp: false } } } };
  });
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-google");
  await page.goto(page.url().split("#")[0] + "#decks");
  await expect(page.locator(".deck", { hasText: "Cloud Java" })).toBeVisible();
  await page.locator("nav.top button[aria-label='Settings']").click();
  await page.locator("#st-sync button", { hasText: "Sign out" }).click();
  await page.waitForTimeout(200);
  const ls = await page.evaluate(() => localStorage.getItem("recall-pwa-v1"));
  expect(ls).toBeNull();
  await page.goto(page.url().split("#")[0] + "#decks");
  await expect(page.locator(".deck")).toHaveCount(0);
});

test("guest sign-out requires a second confirming click", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-guest");
  await page.locator("nav.top button[aria-label='Settings']").click();
  await page.locator("#st-sync button", { hasText: "Sign out" }).click();
  let calls = await page.evaluate(() => window.__authCalls);
  expect(calls.filter(c => c[0] === "signout").length).toBe(0); // armed, not fired
  await page.locator("#st-sync button", { hasText: /Really|lose/i }).click();
  await page.waitForTimeout(200);
  calls = await page.evaluate(() => window.__authCalls);
  expect(calls.filter(c => c[0] === "signout").length).toBe(1);
});

test("stale device data never resurrects into the cloud on sign-in", async ({ page }) => {
  // the account was wiped server-side; this device still has an old local copy
  await page.addInitScript(() => {
    window.__cloudDecks = { cloudd: { name: "Cloud Deck", cards: {} } };
    try { localStorage.setItem("recall-pwa-v1", JSON.stringify({ decks: { locald: { name: "Stale Old Deck", cards: {} } }, meta: {} })); } catch (e) {}
  });
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-google");
  await page.waitForTimeout(300);
  const writes = await page.evaluate(() => window.__fsWrites.filter(w => w[0].includes("decks/")));
  expect(writes.length).toBe(0); // nothing uploaded — cloud is the source of truth
  await page.goto(page.url().split("#")[0] + "#decks");
  await expect(page.locator(".deck", { hasText: "Cloud Deck" })).toBeVisible();
  await expect(page.locator(".deck", { hasText: "Stale Old Deck" })).toHaveCount(0);
});

test("empty cloud account stays empty after sign-in despite stale device data", async ({ page }) => {
  await page.addInitScript(() => {
    window.__cloudDecks = {};
    try { localStorage.setItem("recall-pwa-v1", JSON.stringify({ decks: { locald: { name: "Stale Old Deck", cards: {} } }, meta: {} })); } catch (e) {}
  });
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-google");
  await page.waitForTimeout(300);
  const writes = await page.evaluate(() => window.__fsWrites);
  expect(writes.length).toBe(0);
  await expect(page.locator("main h3", { hasText: "Welcome" })).toBeVisible();
});

test("guest upgrade updates the UI without a reload", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-guest");
  await page.getByRole("button", { name: "Create account" }).first().click();
  await page.click("#au-google"); // upgrade via Google link — path that forgot to re-render
  await expect(page.locator("#dlg-auth")).toBeHidden();
  await expect(page.locator(".notice", { hasText: "guest" })).toHaveCount(0);
  await page.locator("nav.top button[aria-label='Settings']").click();
  await expect(page.locator("#st-sync")).toContainText("Synced as g@example.com");
  const calls = await page.evaluate(() => window.__authCalls);
  expect(calls.some(c => c[0] === "link-popup")).toBe(true);
});

test("sign out lands on the gate with a fresh sign-in offer", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-google");
  await page.locator("nav.top button[aria-label='Settings']").click();
  await page.locator("#st-sync button", { hasText: "Sign out" }).click();
  await page.waitForTimeout(200);
  await expect(page.locator("#gate")).toBeVisible();
  await expect(page.locator("#gate button", { hasText: "Sign in" })).toBeVisible();
});
