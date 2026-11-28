# Recall

Spaced-repetition flashcards — a lightweight, installable take on Anki.

**Live app: https://myrecall-app.web.app**

Sign in with Google on any device and your decks and review progress sync
everywhere. Each user's data is private to their own account. Works offline;
installable on Windows (Chrome/Edge address-bar install), Android (Chrome
install prompt) and iPhone (Share → Add to Home Screen).

## Features

- SM-2 spaced repetition (Anki-style): learning steps, graduation, ease factor,
  lapses
- Simple two-button grading (Forgot / Got it) with an optional
  Again/Hard/Good/Easy mode
- Today view with daily goal ring and streak, cross-deck "study everything due"
  sessions, per-deck mastery bars, review heatmap
- Local-first: full offline copy per device (localStorage + Firestore offline
  persistence), cloud sync via Firebase when signed in
- Import/export JSON backups

## Repository layout

| Path | What it is |
|---|---|
| `pwa/` | The deployed app: single-page PWA, service worker, manifest, icons, Firebase Hosting config |
| `recall.html` | Sibling build of the app for the claude.ai Artifacts runtime (artifact database instead of Firebase) |
| `tests/` | Playwright suite: 19 app tests (against a mock of the database contract), 6 PWA smoke tests, icon generator, DB validator |
| `TEST-PLAN.md` | Full test matrix: what's automated, what stays manual |

## Development

```bash
npm install
npx playwright install chromium
npx playwright test          # run all tests
```

Deploy (requires Firebase CLI auth on project recall-35713):

```bash
cd pwa
npx firebase-tools deploy --only hosting
```

When changing any deployed file, bump the `CACHE` name in `pwa/sw.js` so
installed clients pick up the new version.

## Backend

Firebase project `recall-35713`: Google sign-in + Firestore. Data model:
`users/{uid}/decks/{deckId}` documents (`{name, cards: {id: {f, b, state,
ease, ivl, due, reps, lapses, step, susp}}}`) plus `users/{uid}/meta/app`
(settings and daily review counts). Security rules restrict every document
under `users/{uid}` to that signed-in user. User card content is never
committed to this repository.
