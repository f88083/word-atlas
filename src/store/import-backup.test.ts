import assert from "node:assert/strict";
import { test } from "node:test";
import type { CardState } from "./srs";

// Import the store before defining window so its listener block stays off.
const { store, previewBackup, restoreBackup, emptyProgress, exportBackup, resetProgress, setBookmark } = await import("./store");

const map = new Map<string, string>();
let failKey: string | undefined;
(globalThis as unknown as { window: unknown }).window = { setTimeout: () => 0, clearTimeout: () => {} };
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
  setItem: (k: string, v: string) => {
    if (k === failKey) throw new Error("QuotaExceededError");
    map.set(k, v);
  },
  removeItem: (k: string) => void map.delete(k),
};

const card: CardState = { due: 1, s: 2, d: 5, el: 0, sd: 1, ls: 0, reps: 1, lapses: 0, st: 2, seen: 1 };

test("a backup whose inner progress.version is unsupported is rejected, not silently wiped", async () => {
  await store.activate("word-atlas-open", 1, () => true, () => undefined);
  await store.commit((p) => ({ ...p, cards: { keep: card } }));

  const backup = JSON.stringify({
    app: "word-atlas",
    version: 2,
    progress: { version: 1, datasetId: "word-atlas-open", cards: { keep: card } },
    settings: {},
  });
  const res = previewBackup(backup);

  assert.equal(res.ok, false, "an unreadable backup must not report success");
  assert.deepEqual(Object.keys(store.get().progress.cards), ["keep"], "existing progress must survive a rejected import");
});

test("restoring rolls back every written dataset if a later dataset or shared settings fail", async () => {
  const data = JSON.parse(await exportBackup());
  data.datasets["word-atlas-open"].progress.bookmarks.push("invoice");
  data.datasets.toeic.progress.bookmarks.push("book");
  data.datasets["daily-phrases"].startLevel = 3;
  data.settings.dailyNew = 25;
  const result = previewBackup(JSON.stringify(data));
  assert.ok(result.ok);
  const before = new Map(map);
  for (const key of ["word-atlas:v2:toeic", "word-atlas:settings"]) {
    failKey = key;
    assert.equal((await restoreBackup(result.plan)).ok, false);
    assert.deepEqual(map, before);
  }
  failKey = undefined;
  assert.equal((await restoreBackup(result.plan)).ok, true);
  assert.equal(store.get().settings.dailyNew, 25);
  const restored = JSON.parse(await exportBackup());
  assert.equal(restored.datasets["daily-phrases"].startLevel, 3);
  assert.deepEqual(restored.datasets.toeic.progress.bookmarks, ["book"]);
});

test("unknown empty datasets reject the complete backup", async () => {
  const data = JSON.parse(await exportBackup());
  data.datasets.unknown = { progress: emptyProgress("unknown"), startLevel: 0 };
  const result = previewBackup(JSON.stringify(data));
  assert.ok(!result.ok);
  assert.deepEqual(result.unsupported, ["unknown"]);
});

test("restoring an older backup preserves the local reset sequence", async () => {
  await store.activate("toeic", 1, () => true, () => undefined);
  assert.equal(await setBookmark("invoice", true), "saved");
  const backup = await exportBackup();
  assert.equal(await resetProgress(), "saved");
  const sequence = store.get().progress.resetSequence;
  assert.ok(sequence > 0);
  assert.equal(JSON.parse(await exportBackup()).datasets.toeic.progress.resetSequence, undefined);

  const result = previewBackup(backup);
  assert.ok(result.ok);
  assert.equal((await restoreBackup(result.plan)).ok, true);
  assert.equal(store.get().progress.resetSequence, sequence);
  assert.ok(store.get().progress.bookmarks.includes("invoice"));
});
