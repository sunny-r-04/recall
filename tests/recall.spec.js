// @ts-check
const { test, expect } = require("@playwright/test");
const path = require("path");
const { execSync } = require("child_process");

const PAGE = "file:///" + path.join(__dirname, "..", ".build", "index.html").replace(/\\/g, "/");
const MOCK = path.join(__dirname, "mock-claude.js");

test.beforeAll(() => { execSync("node " + JSON.stringify(path.join(__dirname, "build.js"))); });

const MIN = 60000, DAY = 86400000;
function dayKey(offset) {
  const d = new Date(Date.now() - offset * DAY);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function seedDocs() {
  const now = Date.now();
  return {
    "decks/due": { name: "Due Deck", cards: {
      "c-learn": { f: "learning card", b: "LB", state: "learning", ease: 2.5, ivl: 0, due: now - MIN, reps: 1, lapses: 0, step: 0, susp: false },
      "c-rev": { f: "review card", b: "RB", state: "review", ease: 2.5, ivl: 10, due: now - 3600000, reps: 5, lapses: 0, step: 0, susp: false },
      "c-future": { f: "future card", b: "FB", state: "review", ease: 2.5, ivl: 30, due: now + 5 * DAY, reps: 8, lapses: 0, step: 0, susp: false },
      "c-susp": { f: "suspended card", b: "SB", state: "new", ease: 2.5, ivl: 0, due: 0, reps: 0, lapses: 0, step: 0, susp: true },
    } },
    "decks/java": { name: "Java", cards: {
      "c-new1": { f: "What is the JVM?", b: "A virtual machine", state: "new", ease: 2.5, ivl: 0, due: 0, reps: 0, lapses: 0, step: 0, susp: false },
      "c-new2": { f: "What is the JRE?", b: "Runtime environment", state: "new", ease: 2.5, ivl: 0, due: 0, reps: 0, lapses: 0, step: 0, susp: false },
    } },
    "decks/xss": { name: "XSS Deck", cards: {
      "c-x": { f: 'evil <script>window.__pwn=1</script><img src=x onerror="window.__pwn=2"> front', b: "<b>bold ok</b><u>u ok</u>", state: "new", ease: 2.5, ivl: 0, due: 0, reps: 0, lapses: 0, step: 0, susp: false },
    } },
    "meta/app": { days: { [dayKey(1)]: 20, [dayKey(2)]: 15 }, goal: 30, mode: "simple", newPerSession: 15 },
  };
}

async function open(page, { seed = seedDocs(), hash = "", mock = true } = {}) {
  if (mock) {
    await page.addInitScript(s => { window.__seedDocs = s; }, seed);
    await page.addInitScript({ path: MOCK });
  }
  await page.goto(PAGE + hash);
}

// 1. boot with data
test("Today view shows correct counts from seeded store", async ({ page }) => {
  await open(page);
  await expect(page.locator(".chip", { hasText: "1 due" })).toBeVisible();
  await expect(page.locator(".chip", { hasText: "1 learning" })).toBeVisible();
  await expect(page.locator(".chip", { hasText: "3 new" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Study everything due/ })).toBeEnabled();
});

// 2. empty store
test("empty store shows designed empty state", async ({ page }) => {
  await open(page, { seed: {} });
  await expect(page.locator("h3", { hasText: "No decks yet" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a card" })).toBeVisible();
});

// 3. no runtime at all
test("without storage runtime an offline notice appears", async ({ page }) => {
  await open(page, { mock: false });
  await expect(page.locator(".notice.offline")).toBeVisible();
  await page.click('nav.top button[data-nav="decks"]');
  await expect(page.locator(".section-head h2", { hasText: "Decks" })).toBeVisible();
});

// 4. hash routing
test("hash routes to stats on load and nav updates hash", async ({ page }) => {
  await open(page, { hash: "#stats" });
  await expect(page.locator(".section-head h2", { hasText: "Stats" })).toBeVisible();
  await page.click('nav.top button[data-nav="decks"]');
  expect(new URL(page.url()).hash).toBe("#decks");
});

// 5-6. deck list and detail
test("deck list and deck detail render cards with state pills", async ({ page }) => {
  await open(page, { hash: "#decks" });
  await expect(page.locator(".deck")).toHaveCount(3);
  await page.click(".deck:has-text('Due Deck')");
  await expect(page.locator(".rowitem")).toHaveCount(4);
  await expect(page.locator(".rowitem .pill", { hasText: "suspended" })).toBeVisible();
  await page.click(".section-head button:has-text('←')");
  await expect(page.locator(".deck")).toHaveCount(3);
});

// 7-10. full smart session
test("smart session: order learning→review→new, grading persists, completion screen", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /Study everything due/ }).click();

  // card 1: learning card first
  await expect(page.locator(".qcard")).toContainText("learning card");
  await page.getByRole("button", { name: "Show answer" }).click();
  await expect(page.locator(".qcard")).toContainText("LB");
  await page.locator(".answers .got").click();

  // card 2: review card; Forgot → lapse
  await expect(page.locator(".qcard")).toContainText("review card");
  await page.getByRole("button", { name: "Show answer" }).click();
  await page.locator(".answers .forgot").click();
  const lapsed = await page.evaluate(() => window.__mockdb.store.get("decks/due").cards["c-rev"]);
  expect(lapsed.state).toBe("learning");
  expect(lapsed.lapses).toBe(1);
  expect(lapsed.ease).toBeCloseTo(2.3, 5);

  // cards 3-5: the new cards
  for (const front of ["What is the JVM?", "What is the JRE?", "evil"]) {
    await expect(page.locator(".qcard")).toContainText(front);
    await page.getByRole("button", { name: "Show answer" }).click();
    await page.locator(".answers .got").click();
  }
  await expect(page.locator(".done-wrap")).toContainText("5 cards reviewed");

  const newCard = await page.evaluate(() => window.__mockdb.store.get("decks/java").cards["c-new1"]);
  expect(newCard.state).toBe("learning");
  expect(newCard.step).toBe(1);

  // back home, today counter advanced
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.locator(".ring .num")).toHaveText("5");
});

// 11. keyboard
test("keyboard: space reveals, 3 grades good", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /Study everything due/ }).click();
  await expect(page.locator(".qcard")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.locator(".answers .got")).toBeVisible();
  await page.keyboard.press("3");
  await expect(page.locator(".qcard")).toContainText("review card");
});

// 12. full grading mode
test("full mode shows 4 grading buttons with previews", async ({ page }) => {
  const seed = seedDocs();
  seed["meta/app"].mode = "full";
  await open(page, { seed });
  await page.getByRole("button", { name: /Study everything due/ }).click();
  await page.getByRole("button", { name: "Show answer" }).click();
  for (const label of ["Again", "Hard", "Good", "Easy"]) {
    await expect(page.locator(".answers button", { hasText: label })).toBeVisible();
  }
});

// 13. add card to existing deck
test("add card into existing deck persists and clears form", async ({ page }) => {
  await open(page, { hash: "#add" });
  await page.selectOption("#add-deck", "java");
  await page.fill("#add-front", "What is a lambda?");
  await page.fill("#add-back", "Anonymous function");
  await page.getByRole("button", { name: "Save card" }).click();
  await expect(page.locator("#add-msg")).toContainText("Saved");
  await expect(page.locator("#add-front")).toHaveValue("");
  const deck = await page.evaluate(() => window.__mockdb.store.get("decks/java"));
  const fronts = Object.values(deck.cards).map(c => c.f);
  expect(fronts).toContain("What is a lambda?");
});

// 14. add card creating a new deck
test("add card with new deck creates the deck doc", async ({ page }) => {
  await open(page, { hash: "#add" });
  await page.selectOption("#add-deck", "__new__");
  await expect(page.locator("#add-newdeck")).toBeVisible();
  await page.fill("#add-newdeck", "Docker");
  await page.fill("#add-front", "What is a container?");
  await page.getByRole("button", { name: "Save card" }).click();
  const found = await page.evaluate(() => {
    for (const [p, d] of window.__mockdb.store) if (p.startsWith("decks/docker")) return d;
    return null;
  });
  expect(found).not.toBeNull();
  expect(found.name).toBe("Docker");
  expect(Object.values(found.cards).some(c => c.f.includes("container"))).toBe(true);
});

// 15. edit card and move deck
test("edit card text and move to another deck", async ({ page }) => {
  await open(page, { hash: "#decks" });
  await page.click(".deck:has-text('Java')");
  await page.click(".rowitem:has-text('What is the JVM?')");
  await page.fill("#ec-front", "JVM = ?");
  await page.selectOption("#ec-deck", "due");
  await page.click("#ec-save");
  const moved = await page.evaluate(() => ({
    java: Object.keys(window.__mockdb.store.get("decks/java").cards),
    due: window.__mockdb.store.get("decks/due").cards["c-new1"],
  }));
  expect(moved.java).not.toContain("c-new1");
  expect(moved.due.f).toContain("JVM = ?");
});

// 16. delete card two-step
test("card delete requires two clicks", async ({ page }) => {
  await open(page, { hash: "#decks" });
  await page.click(".deck:has-text('Java')");
  await page.click(".rowitem:has-text('What is the JRE?')");
  await page.click("#ec-del");
  await expect(page.locator("#ec-del")).toHaveText("Really delete?");
  await page.click("#ec-del");
  const cards = await page.evaluate(() => Object.keys(window.__mockdb.store.get("decks/java").cards));
  expect(cards).not.toContain("c-new2");
});

// 17. rename deck
test("rename deck persists", async ({ page }) => {
  await open(page, { hash: "#decks" });
  await page.click(".deck:has-text('Java')");
  await page.click("button:has-text('Rename')");
  await page.fill("#rn-name", "Java Core");
  await page.click("#rn-go");
  const name = await page.evaluate(() => window.__mockdb.store.get("decks/java").name);
  expect(name).toBe("Java Core");
});

// 18. delete deck with confirm, and Keep cancels
test("deck delete confirms inline; Keep cancels", async ({ page }) => {
  await open(page, { hash: "#decks" });
  await page.click(".deck:has-text('XSS Deck')");
  await page.click(".section-head button:has-text('Delete')");
  await page.click("#del-confirm button:has-text('Keep')");
  expect(await page.evaluate(() => window.__mockdb.store.has("decks/xss"))).toBe(true);
  await page.click(".section-head button:has-text('Delete')");
  await page.click("#del-confirm button:has-text('Yes, delete')");
  await expect(page.locator(".section-head h2", { hasText: "Decks" })).toBeVisible();
  expect(await page.evaluate(() => window.__mockdb.store.has("decks/xss"))).toBe(false);
});

// 19. stats
test("stats tiles, streak and heatmap", async ({ page }) => {
  await open(page, { hash: "#stats" });
  const tile = l => page.locator(".stat", { hasText: l }).locator(".v");
  await expect(tile("day streak")).toHaveText("2");
  await expect(tile("reviews today")).toHaveText("0");
  await expect(tile("last 7 days")).toHaveText("35");
  await expect(tile("active cards")).toHaveText("6");
  expect(await page.locator(".heat i").count()).toBeGreaterThanOrEqual(84);
});

// 20. settings persistence
test("settings save writes meta doc (debounced)", async ({ page }) => {
  await open(page);
  await page.click("nav.top button[aria-label='Settings']");
  await page.selectOption("#st-mode", "full");
  await page.fill("#st-goal", "50");
  await page.click("#st-save");
  await page.waitForTimeout(2200);
  const meta = await page.evaluate(() => window.__mockdb.store.get("meta/app"));
  expect(meta.mode).toBe("full");
  expect(meta.goal).toBe(50);
});

// 21. sanitizer
test("hostile card HTML cannot execute or inject", async ({ page }) => {
  await open(page, { hash: "#decks" });
  await page.click(".deck:has-text('XSS Deck')");
  await page.getByRole("button", { name: /Study this deck/ }).click();
  await expect(page.locator(".qcard")).toContainText("evil");
  await page.getByRole("button", { name: "Show answer" }).click();
  await expect(page.locator(".qcard b", { hasText: "bold ok" })).toBeVisible();
  expect(await page.locator(".qcard script, .qcard img").count()).toBe(0);
  expect(await page.evaluate(() => window.__pwn)).toBeUndefined();
});

// 22. responsive
test("mobile 400px: tab bar, no horizontal scroll", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await open(page);
  await expect(page.locator("nav.tabs")).toBeVisible();
  await expect(page.locator("nav.top")).toBeHidden();
  await expect(page.locator(".fab-add")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.click('nav.tabs button[data-nav="stats"]');
  await expect(page.locator(".section-head h2", { hasText: "Stats" })).toBeVisible();
});

// 23. scheduler transitions
test("scheduler: graduation, easy bonus, lapse floor", async ({ page }) => {
  await open(page);
  const r = await page.evaluate(() => {
    const now = Date.now();
    const out = {};
    let c = { state: "new", ease: 2.5, ivl: 0, due: 0, step: 0, lapses: 0 };
    schedule(c, 3, now); out.afterGood1 = { state: c.state, step: c.step };
    schedule(c, 3, now); out.afterGood2 = { state: c.state, ivl: c.ivl };
    let e = { state: "new", ease: 2.5, ivl: 0, due: 0, step: 0, lapses: 0 };
    schedule(e, 4, now); out.easyNew = { state: e.state, ivl: e.ivl };
    let rv = { state: "review", ease: 1.35, ivl: 100, due: now, step: 0, lapses: 0 };
    schedule(rv, 1, now); out.lapse = { ease: rv.ease, state: rv.state, lapses: rv.lapses };
    let g = { state: "review", ease: 2.5, ivl: 10, due: now, step: 0, lapses: 0 };
    schedule(g, 3, now); out.goodReview = { ivl: g.ivl };
    return out;
  });
  expect(r.afterGood1).toEqual({ state: "learning", step: 1 });
  expect(r.afterGood2).toEqual({ state: "review", ivl: 1 });
  expect(r.easyNew).toEqual({ state: "review", ivl: 4 });
  expect(r.lapse.ease).toBeCloseTo(1.3, 5);
  expect(r.lapse.state).toBe("learning");
  expect(r.lapse.lapses).toBe(1);
  expect(r.goodReview.ivl).toBe(25);
});
