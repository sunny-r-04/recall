# Recall storage design

Grounded in *Designing Data-Intensive Applications* (Kleppmann & Riccomini,
2nd ed. 2026) and the official Firestore best-practices / data-structure docs.
Reviewed and hardened 2026-11-27 (app v9).

## Model

```
users/{uid}/decks/{deckId}   one doc per deck: { name, cards: { cId: {...} } }
users/{uid}/meta/app         settings + per-day review counts
```

- **Per user, not per device.** Everything keys off the Firebase Auth uid.
  Devices hold only a localStorage read cache plus Firestore's offline
  persistence; neither is ever uploaded (v7 rule: cloud is the single source
  of truth — a device cache must not resurrect deleted data).
- **Cards as a map, not a subcollection.** Firestore guidance: maps fit
  bounded lists; subcollections fit unbounded growth. A deck holds tens of
  cards (~500 bytes each), far below the 1 MiB document cap, and loading a
  user's whole collection stays a single listener on one small collection.

## Write path (v9: precision writes)

DDIA: replicated last-writer-wins loses concurrent updates; the fix is to
shrink the conflict unit. Firestore: prefer many small writes over rewriting
large documents.

- A review/edit/add/delete of one card writes **one field path**:
  `deckRef.update({ "cards.<cid>": card })` (delete via `FieldValue.delete()`).
  Two devices reviewing *different* cards of the same deck now merge cleanly;
  the conflict unit shrank from the whole deck to a single card. Same-card
  concurrent edits remain LWW, which is correct for a single-owner app.
- Whole-document `set` remains only for: deck create/rename, import, and the
  fallback when the deck doc doesn't exist yet.
- `meta.days` is pruned to the most recent 400 days on save (DDIA: no
  unbounded state; also keeps the meta doc far from the 1 MiB cap forever).

## Tests

`tests/auth.spec.js` ("storage precision" block): a review transmits exactly
one `cards.<cid>` field update; concurrent per-card updates from two sources
both survive; card deletion removes exactly one field; daily history caps at
400 entries. The Firebase mock applies dotted field paths and delete
sentinels the way Firestore does.

## Known trade-offs

- No review event log (an append-only revlog would be the DDIA-pure source of
  truth for stats); daily aggregates are enough for the current UX.
- Same-card concurrent edits are last-writer-wins by design.
- Deck rename rewrites the deck doc (rare, acceptable).
