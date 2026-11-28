// @ts-check
// Smoke tests for the PWA build (localStorage persistence, no claude.ai runtime).
const { test, expect } = require("@playwright/test");
const path = require("path");
const fs = require("fs");

const PAGE = "file:///" + path.join(__dirname, "..", "pwa", "index.html").replace(/\\/g, "/");
const MIN = 60000;

function seedState() {
  const now = Date.now();
  return {
    decks: {
      java: { name: "Java", cards: {
        c1: { f: "What is the JVM?", b: "A VM", state: "new", ease: 2.5, ivl: 0, due: 0, reps: 0, lapses: 0, step: 0, susp: false },
        c2: { f: "due card", b: "B", state: "review", ease: 2.5, ivl: 10, due: now - MIN, reps: 3, lapses: 0, step: 0, susp: false },
      } },
    },
    meta: { days: {}, goal: 30, mode: "simple", newPerSession: 15 },
  };
}
async function open(page, state) {
  // these tests cover device-local mode (no sync configured): neutralize the shipped config
  await page.addInitScript(() => { Object.defineProperty(window, "FIREBASE_CONFIG", { get: () => null, set: () => {} }); });
  if (state) await page.addInitScript(s => { try { localStorage.setItem("recall-pwa-v1", JSON.stringify(s)); } catch (e) {} }, state);
  await page.goto(PAGE);
}

test("PWA boots from localStorage and shows counts", async ({ page }) => {
  await open(page, seedState());
  await expect(page.locator(".chip", { hasText: "1 due" })).toBeVisible();
  await expect(page.locator(".chip", { hasText: "1 new" })).toBeVisible();
});

test("PWA empty state offers add and import", async ({ page }) => {
  await open(page);
  await expect(page.locator("h3", { hasText: "Welcome to Recall" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import backup" })).toBeVisible();
});

test("PWA deck options sit behind the menu button", async ({ page }) => {
  await open(page, seedState());
  await page.goto(page.url().split("#")[0] + "#decks");
  await page.click(".deck:has-text('Java')");
  await expect(page.locator("#deck-menu")).toBeHidden();
  await page.click("button[aria-label='Deck options']");
  await expect(page.locator("#deck-menu button", { hasText: "Rename" })).toBeVisible();
  await expect(page.locator("#deck-menu button", { hasText: "Delete deck" })).toBeVisible();
});

test("PWA study session persists to localStorage", async ({ page }) => {
  await open(page, seedState());
  await page.getByRole("button", { name: /Start studying/ }).click();
  await expect(page.locator("nav.tabs")).toHaveAttribute("hidden", ""); // immersive mode
  await page.getByRole("button", { name: "Show answer" }).click();
  await page.locator(".answers .got").click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("recall-pwa-v1")));
  expect(saved.decks.java.cards.c2.ivl).toBe(25);
  expect(saved.decks.java.cards.c2.reps).toBe(4);
});

test("PWA import restores a backup file", async ({ page }) => {
  await open(page);
  const backup = { meta: { days: {}, goal: 30, mode: "simple", newPerSession: 15 }, decks: seedState().decks };
  const tmp = path.join(__dirname, "..", ".build", "import-fixture.json");
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(backup));
  await page.locator("nav.top button[aria-label='Settings']").click();
  const chooser = page.waitForEvent("filechooser");
  await page.locator("#st-import").click();
  (await chooser).setFiles(tmp);
  await expect(page.locator(".deck", { hasText: "Java" })).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("recall-pwa-v1")));
  expect(Object.keys(saved.decks)).toContain("java");
});

test("PWA rewards: XP for reviews, bonus on daily quest completion", async ({ page }) => {
  const s = seedState();
  s.meta.goal = 5; // quest completes within this session
  s.decks.java.cards = {};
  for (let i = 0; i < 5; i++) s.decks.java.cards["c" + i] = { f: "q" + i, b: "a", state: "review", ease: 2.5, ivl: 5, due: Date.now() - 60000, reps: 1, lapses: 0, step: 0, susp: false };
  await open(page, s);
  await page.getByRole("button", { name: /Start studying/ }).click();
  for (let i = 0; i < 5; i++) {
    await page.getByRole("button", { name: "Show answer" }).click();
    await page.locator(".answers .got").click();
  }
  await expect(page.locator(".done-wrap")).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("recall-pwa-v1")).meta.xp);
  // 5 correct = 50, +15 combo bonus at 5-streak, +50 quest = 115
  expect(saved).toBe(115);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.locator("#hdr-stats .hdr-chip.xp")).toContainText("115");
  await expect(page.locator(".quest")).toContainText("complete");
});

test("new-deck form can be cancelled, escaped, and rejects empty names", async ({ page }) => {
  await open(page, seedState());
  await page.goto(page.url().split("#")[0] + "#decks");
  // cancel button
  await page.getByRole("button", { name: /New deck/ }).click();
  await expect(page.locator("#nd-name")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator("#nd-name")).toHaveCount(0);
  // escape key
  await page.getByRole("button", { name: /New deck/ }).click();
  await page.press("#nd-name", "Escape");
  await expect(page.locator("#nd-name")).toHaveCount(0);
  // empty name does not create and the form stays usable
  await page.getByRole("button", { name: /New deck/ }).click();
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.locator("#nd-name")).toBeVisible();
  const count = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("recall-pwa-v1")).decks).length);
  expect(count).toBe(1);
  // Enter in the field creates
  await page.fill("#nd-name", "Via Enter");
  await page.press("#nd-name", "Enter");
  await expect(page.locator(".deck", { hasText: "Via Enter" })).toBeVisible();
});

test("rename form can be cancelled without changing the name", async ({ page }) => {
  await open(page, seedState());
  await page.goto(page.url().split("#")[0] + "#decks");
  await page.click(".deck:has-text('Java')");
  await page.click("button[aria-label='Deck options']");
  await page.click("#deck-menu button:has-text('Rename')");
  await page.fill("#rn-name", "Should Not Stick");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator("#rn-name")).toHaveCount(0);
  const name = await page.evaluate(() => JSON.parse(localStorage.getItem("recall-pwa-v1")).decks.java.name);
  expect(name).toBe("Java");
});

test("abandoned delete confirmation disarms on navigation", async ({ page }) => {
  await open(page, seedState());
  await page.goto(page.url().split("#")[0] + "#decks");
  await page.click(".deck:has-text('Java')");
  await page.click("button[aria-label='Deck options']");
  await page.click("#deck-menu button:has-text('Delete deck')");
  await expect(page.locator("#del-confirm")).toBeVisible();
  // walk away without answering
  await page.click("nav.top button[data-nav='home']");
  await page.goto(page.url().split("#")[0] + "#decks");
  await page.click(".deck:has-text('Java')");
  await page.click("button[aria-label='Deck options']");
  await page.click("#deck-menu button:has-text('Delete deck')");
  // must ASK again, not delete instantly
  await expect(page.locator("#del-confirm")).toBeVisible();
  const stillThere = await page.evaluate(() => !!JSON.parse(localStorage.getItem("recall-pwa-v1")).decks.java);
  expect(stillThere).toBe(true);
});

test("settings has an update button that refreshes the app", async ({ page }) => {
  await open(page, seedState());
  await page.locator("nav.top button[aria-label='Settings']").click();
  const btn = page.getByRole("button", { name: /Check for updates/ });
  await expect(btn).toBeVisible();
  // plant a marker that only survives if the page does NOT reload
  await page.evaluate(() => { window.__noReload = true; });
  await btn.click();
  // no service worker controls a file:// page, so the button falls back to a full refresh
  await page.waitForFunction(() => !window.__noReload);
  await expect(page.locator(".chip", { hasText: "1 due" })).toBeVisible(); // app booted again, data intact
});

test("PWA no horizontal scroll at 400px with tab bar", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await open(page, seedState());
  await expect(page.locator("nav.tabs")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("manifest and sw are well-formed and referenced", async ({ page }) => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "pwa", "manifest.webmanifest"), "utf8"));
  expect(manifest.display).toBe("standalone");
  for (const icon of manifest.icons) {
    expect(fs.existsSync(path.join(__dirname, "..", "pwa", icon.src.split("?")[0]))).toBe(true);
  }
  // sw.js parses
  new Function(fs.readFileSync(path.join(__dirname, "..", "pwa", "sw.js"), "utf8"));
  await open(page, seedState());
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "manifest.webmanifest");
});

