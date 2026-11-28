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
      if (p === "bad") { const err = new Error("bad pw"); err.code = "auth/wrong-password"; throw err; }
      fire({ email: e, isAnonymous: false, uid: "u-pw" });
    },
    async createUserWithEmailAndPassword(e, p) {
      window.__authCalls.push(["pw-create", e, p]);
      if (p.length < 6) { const err = new Error("weak"); err.code = "auth/weak-password"; throw err; }
      fire({ email: e, isAnonymous: false, uid: "u-new" });
    },
    async signInAnonymously() { window.__authCalls.push(["guest"]); fire({ isAnonymous: true, uid: "u-guest" }); },
    async sendSignInLinkToEmail(e, opts) { window.__authCalls.push(["magic", e, opts && opts.url]); },
    async sendPasswordResetEmail(e) { window.__authCalls.push(["reset", e]); },
    async signInWithPopup() { window.__authCalls.push(["google"]); fire({ email: "g@example.com", displayName: "G", isAnonymous: false, uid: "u-g" }); },
    async signOut() { window.__authCalls.push(["signout"]); fire(null); },
  };
  function colMock(path) {
    return {
      doc: (id) => ({
        collection: (p) => colMock(path + "/" + id + "/" + p),
        set: async () => {},
        delete: async () => {},
        onSnapshot: (cb) => { cb({ exists: false, data: () => null }); return () => {}; },
      }),
      get: async () => ({ empty: true, forEach() {} }),
      onSnapshot: (cb) => { cb({ forEach() {} }); return () => {}; },
    };
  }
  const dbMock = { enablePersistence: async () => {}, collection: colMock };
  window.firebase = {
    initializeApp() {},
    auth: Object.assign(() => authObj, {
      GoogleAuthProvider: class {},
      EmailAuthProvider: { credential: (e, p) => ({ e, p }) },
    }),
    firestore: Object.assign(() => dbMock, {}),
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

test("sign out returns to local mode with sign-in offer", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await page.click("#au-google");
  await page.locator("nav.top button[aria-label='Settings']").click();
  await page.locator("#st-sync button", { hasText: "Sign out" }).click();
  await page.waitForTimeout(200);
  await page.locator("nav.top button[aria-label='Settings']").click();
  await expect(page.locator("#st-sync")).toContainText("Sign in to sync");
});
