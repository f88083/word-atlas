import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Atlas } from "../atlas/types";
import { Rating } from "./srs";

const { store, setBookmark, dayKey, loadProgress, refreshStore, resetProgress, saveTypingRound } = await import("./store");
const { advance, answer } = await import("./session");

const map = new Map<string, string>();
let failWrites = false;
(globalThis as unknown as { window: unknown }).window = {
  setTimeout: () => 0, clearTimeout: () => {}, addEventListener: () => {},
};
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
  setItem: (k: string, v: string) => {
    if (failWrites) throw new Error("QuotaExceededError");
    map.set(k, v);
  },
  removeItem: (k: string) => void map.delete(k),
};

beforeEach(() => {
  map.clear();
  failWrites = false;
});

let tabNumber = 0;
function openTab(): Promise<typeof import("./store")> {
  return import(new URL(`./store.ts?tab=${++tabNumber}`, import.meta.url).href);
}

for (const synced of [true, false]) {
  test(`a reset in another tab discards an older bookmark retry (${synced ? "synced" : "unsynced"})`, async () => {
    const a = await openTab();
    const b = await openTab();
    await a.store.activate("toeic", 1, () => true, () => undefined);
    await a.setBookmark("invoice", true);
    await b.store.activate("toeic", 1, () => true, () => undefined);

    const sequence = a.store.get().progress.resetSequence;
    failWrites = true;
    assert.equal(await a.setBookmark("book", true), "failed");
    failWrites = false;
    assert.equal(await b.resetProgress(), "saved");
    if (synced) a.refreshStore();
    assert.deepEqual(a.store.get().progress.bookmarks, synced ? [] : ["invoice"]);
    assert.equal(a.store.get().saveError, !synced);

    assert.equal(await a.store.activate("daily-phrases", 1, () => true, () => undefined), "saved");
    assert.equal(await a.store.activate("toeic", 1, () => true, () => undefined), "saved");
    assert.deepEqual(a.store.get().progress.bookmarks, []);
    assert.equal(a.store.get().saveError, false);
    const reloaded = await openTab();
    await reloaded.store.activate("toeic", 1, () => true, () => undefined);
    assert.deepEqual(reloaded.store.get().progress.bookmarks, []);
    assert.equal(await a.setBookmark("book", true, sequence), "conflict");
    assert.equal(await a.setBookmark("book", true), "saved");
    b.refreshStore();
    assert.deepEqual(b.store.get().progress.bookmarks, ["book"]);
  });
}

test("a failed reset in another tab keeps legacy progress and allows the old write to retry", async () => {
  const a = await openTab();
  const b = await openTab();
  const key = a.progressKey("toeic");
  const legacy = JSON.stringify({ version: 2, datasetId: "toeic", bookmarks: ["invoice"] });
  map.set(key, legacy);
  await a.store.activate("toeic", 1, () => true, () => undefined);
  await b.store.activate("toeic", 1, () => true, () => undefined);
  assert.equal(a.store.get().progress.resetSequence, 0);
  failWrites = true;
  assert.equal(await a.setBookmark("book", true), "failed");
  assert.equal(await b.resetProgress(), "failed");
  assert.equal(map.get(key), legacy);
  failWrites = false;

  a.refreshStore();
  assert.equal(a.store.get().saveError, true);
  assert.equal(await a.store.activate("daily-phrases", 1, () => true, () => undefined), "saved");
  assert.deepEqual(b.loadProgress("toeic").bookmarks, ["book", "invoice"]);
  assert.equal(b.loadProgress("toeic").resetSequence, 0);
});

test("cross-tab reset rejects automatic and manual retries for all three practice modes", async () => {
  const a = await openTab();
  const b = await openTab();
  await a.store.activate("toeic", 1, () => true, () => undefined);
  await b.store.activate("toeic", 1, () => true, () => undefined);
  const sequence = a.store.get().progress.resetSequence;
  const rounds = (["word", "sentence", "dictation"] as const).map((mode) => ({ mode, items: 1, wpm: 20, accuracy: 100 }));
  failWrites = true;
  for (const [index, round] of rounds.entries())
    assert.equal(await a.saveTypingRound("toeic", index, round, sequence), "failed");
  failWrites = false;

  assert.equal(await b.resetProgress(), "saved");
  assert.equal(b.store.get().progress.resetSequence, sequence + 1);
  assert.equal(await a.store.activate("daily-phrases", 1, () => true, () => undefined), "saved");
  assert.equal(await a.store.activate("toeic", 1, () => true, () => undefined), "saved");
  for (const [index, round] of rounds.entries())
    assert.equal(await a.saveTypingRound("toeic", index, round, sequence), "conflict");
  assert.deepEqual(b.loadProgress("toeic").typing, []);
  assert.equal(await a.saveTypingRound("toeic", 3, rounds[0]), "saved");
  assert.equal(b.loadProgress("toeic").typing.length, 1);
});

test("a failed bookmark write stays uncommitted, and a switch retries saving it", async () => {
  const key = "word-atlas:v2:word-atlas-open";
  await store.activate("word-atlas-open", 1, () => true, () => undefined);
  failWrites = true;
  assert.equal(await setBookmark("star", true), "failed");
  assert.equal(map.has(key), false, "nothing persisted during the failure");
  assert.equal(await store.activate("toeic", 1, () => true, () => undefined), "failed");
  assert.equal(store.get().progress.datasetId, "word-atlas-open");

  failWrites = false;
  assert.equal(await store.activate("toeic", 1, () => true, () => undefined), "saved");
  assert.ok((map.get(key) ?? "").includes("star"), "the retried write contains the bookmark");
});

test("a successful reset discards a failed bookmark across switches and storage reload", async () => {
  await store.activate("toeic", 1, () => true, () => undefined);
  failWrites = true;
  assert.equal(await setBookmark("book", true), "failed");
  assert.equal(store.get().saveError, true);
  failWrites = false;

  assert.equal(await resetProgress(), "saved");
  assert.deepEqual(store.get().progress.bookmarks, []);
  assert.equal(store.get().saveError, false);
  assert.equal(await store.activate("daily-phrases", 1, () => true, () => undefined), "saved");
  assert.equal(await store.activate("toeic", 1, () => true, () => undefined), "saved");
  assert.deepEqual(store.get().progress.bookmarks, []);
  assert.deepEqual(loadProgress("toeic").bookmarks, []);
  assert.equal(store.get().saveError, false);
});

test("a failed reset preserves saved progress and pending writes for retry", async () => {
  await store.activate("toeic", 1, () => true, () => undefined);
  await setBookmark("invoice", true);
  failWrites = true;
  assert.equal(await setBookmark("book", true), "failed");
  assert.equal(await resetProgress(), "failed");
  assert.deepEqual(loadProgress("toeic").bookmarks, ["invoice"]);
  assert.equal(store.get().saveError, true);

  failWrites = false;
  assert.equal(await store.activate("daily-phrases", 1, () => true, () => undefined), "saved");
  assert.equal(await store.activate("toeic", 1, () => true, () => undefined), "saved");
  assert.deepEqual(store.get().progress.bookmarks, ["book", "invoice"]);
  assert.equal(await resetProgress(), "saved");
  assert.deepEqual(loadProgress("toeic").bookmarks, []);
});

test("a reset preserves another dataset's saved progress and pending writes", async (t) => {
  let queue: Promise<unknown> = Promise.resolve();
  t.mock.getter(globalThis, "navigator", () => ({
    locks: {
      request<T>(_name: string, operation: () => T) {
        const pending = queue.then(operation);
        queue = pending.catch(() => undefined);
        return pending;
      },
    },
  }));
  const otherTab = await openTab();
  await otherTab.store.activate("toeic", 1, () => true, () => undefined);
  await store.activate("daily-phrases", 1, () => true, () => undefined);
  assert.equal(await setBookmark("look-forward-to", true), "saved");
  const before = loadProgress("daily-phrases");

  // The original dataset's write can be queued behind a switch.
  const switching = store.activate("toeic", 1, () => true, () => { failWrites = true; });
  const pending = setBookmark("take-care-of", true);
  assert.equal(await switching, "saved");
  assert.equal(await pending, "failed");
  assert.equal(await setBookmark("book", true), "failed");
  failWrites = false;

  assert.equal(await otherTab.resetProgress(), "saved");
  refreshStore();
  assert.deepEqual(loadProgress("daily-phrases"), before);
  assert.equal(store.get().saveError, true);
  assert.equal(await store.activate("daily-phrases", 1, () => true, () => undefined), "saved");
  assert.deepEqual(store.get().progress.bookmarks, ["take-care-of", "look-forward-to"]);
  assert.deepEqual(loadProgress("toeic").bookmarks, []);
  assert.equal(store.get().saveError, false);
});

test("a successful reset discards failed typing, sentence and dictation rounds", async () => {
  await store.activate("toeic", 1, () => true, () => undefined);
  failWrites = true;
  for (const [index, mode] of (["word", "sentence", "dictation"] as const).entries()) {
    assert.equal(await saveTypingRound("toeic", index, { mode, items: 1, wpm: 20, accuracy: 100 }), "failed");
  }
  failWrites = false;

  assert.equal(await resetProgress(), "saved");
  assert.equal(await store.activate("daily-phrases", 1, () => true, () => undefined), "saved");
  assert.equal(await store.activate("toeic", 1, () => true, () => undefined), "saved");
  assert.deepEqual(store.get().progress.typing, []);
  assert.deepEqual(loadProgress("toeic").typing, []);
});

test("activate loads the target progress and commits operations against the latest persisted data", async () => {
  await store.activate("toeic", 1, () => true, () => undefined);
  const key = "word-atlas:v2:toeic";
  map.set(key, JSON.stringify({ version: 2, datasetId: "toeic", bookmarks: ["already-saved"] }));
  await setBookmark("book", true);
  await setBookmark("book", true);
  assert.deepEqual(store.get().progress.bookmarks, ["book", "already-saved"]);
  map.set("word-atlas:content:toeic", "2");
  assert.equal(await setBookmark("book", false), "outdated");
  assert.equal(await resetProgress(), "outdated");
  assert.equal(store.get().readOnly, true);
  assert.deepEqual(store.get().progress.bookmarks, ["book", "already-saved"]);
});

test("introductions do not create a daily record before the first saved answer", async () => {
  const id = "daily-phrases";
  const word = "look-forward-to";
  const atlas = { id, byId: new Map([[word, {}]]) } as Atlas;
  const introduction = { id: word, kind: "intro" as const };
  const quiz = { id: word, kind: "recall" as const };
  await store.activate(id, 1, () => true, () => undefined);
  await store.commit((progress) => ({
    ...progress,
    session: {
      id: "single-phrase", started: Date.now(), contentVersion: 1,
      index: 0, steps: [introduction, quiz], graded: {}, newIds: [word], reviewIds: [],
    },
  }));
  await advance(atlas, store.get().progress.session!, 15);
  assert.deepEqual(store.get().progress.days, {});
  await answer(atlas, store.get().progress.session!, quiz, true, Rating.Good, "good");
  assert.deepEqual(store.get().progress.days[dayKey()], { n: 1, r: 1, c: 1, t: 15 });
});
