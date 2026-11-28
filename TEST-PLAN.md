# Recall — Test Plan

App under test: `recall.html`, published at https://claude.ai/artifact/So5e2Um3GkUGqRPdYy7CQA
Automation: Playwright (Chromium) against a locally built copy of the page with the
claude.ai artifact database replaced by an in-memory mock (`tests/mock-claude.js`).
The mock implements the same contract the real page uses (`doc/collection`,
`get/set/update/delete`, `onSnapshot` with snapshot metadata), so everything except
the real network sync is exercised for real.

## What is automated (tests/recall.spec.js)

| # | Area | Scenario | Checks |
|---|------|----------|--------|
| 1 | Boot | Load with seeded decks | Today view renders, due/new/learning chips show correct counts |
| 2 | Boot | Load with empty store | Designed empty state with "Add a card" call to action |
| 3 | Boot | No storage at all (no `window.claude`) | Offline notice shown, page still navigable |
| 4 | Navigation | Tabs + hash routing | #decks/#stats/#add render the right view; hash drives view on load |
| 5 | Decks | Deck list | Every seeded deck listed with due badge and mastery bar |
| 6 | Decks | Deck detail | Card rows, state pills, counts; back button returns |
| 7 | Study | Smart session (all decks) | Learning-due before review-due before new; progress bar advances |
| 8 | Study | Reveal → "Got it" on a new card | Card becomes learning, step advances, write hits the store, Today counter +1 |
| 9 | Study | "Forgot" on a review card | Card lapses to learning, ease drops, lapse count +1 |
| 10 | Study | Session completion | 🎉 screen with per-session count |
| 11 | Study | Keyboard | Space reveals, "1" = forgot, "3"/Space = got it |
| 12 | Grading modes | Settings → full mode | 4 buttons (Again/Hard/Good/Easy) with interval previews |
| 13 | Add | New card into existing deck | Persisted to store; form clears for rapid entry |
| 14 | Add | New card into a brand-new deck | Inline deck-name field appears; deck doc created |
| 15 | Edit | Edit front/back, move deck | Both deck docs written; change visible in list |
| 16 | Edit | Delete card (two-step confirm) | First click arms, second deletes; store updated |
| 17 | Decks | Rename deck | Name persisted |
| 18 | Decks | Delete deck (inline confirm) | Doc deleted from store; "Keep" cancels |
| 19 | Stats | Counts + streak + heatmap | Tiles match seeded state; heatmap renders 84+ day cells |
| 20 | Settings | Goal/new-per-session persisted | meta doc written (debounced) |
| 21 | Security | Card containing `<script>`/`onerror` HTML | Sanitizer strips it; no dialog/script executes |
| 22 | Responsive | 400px viewport | No horizontal scroll; bottom tab bar visible; desktop nav hidden |
| 23 | Scheduler (unit-ish) | SM-2 transitions via page function | new→learning→review graduation, Easy=4d, lapse ease floor 1.3 |

## What stays manual (real platform behaviours the mock can't prove)

- Real cross-device sync: review a card on the phone, confirm the PC view updates
  (the artifact DB delivers other-device writes live or within ~30 s).
- Signed-out / viewer-without-write behaviour on claude.ai.
- "Download backup" producing a file through the claude.ai downloads capability.
- iOS/Android "Add to Home Screen" presentation.
- Light/dark theme toggle from claude.ai's theme switcher.

## How to run

```
cd Desktop\recall
npx playwright test            # headless
npx playwright test --headed   # watch it
npx playwright show-report
```

`tests/build.js` wraps `recall.html` in the same document skeleton the artifact
platform applies, writing `.build/index.html` — tests run against that file.
