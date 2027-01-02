import assert from "node:assert/strict";
import { test } from "node:test";
import type { Atlas, WordRef } from "../atlas/types";
import { buildSession, distractors, gradeFor, reconcileSession, stepTimer } from "./session";
import { defaultSettings, emptyProgress, type ActiveSession } from "./store";
import { Rating } from "./srs";
import { MEDIA } from "../atlas/types";

let n = 0;
const w = (word: string, zh: string): WordRef => ({ id: `w${n}`, word, zh, ipa: "", cefr: 2, topic: 0, media: 0, order: ++n });

// distractors() only reads atlas.words, so a minimal atlas is enough.
const atlasOf = (words: WordRef[]) => ({ words } as unknown as Atlas);

test("never offers a distractor that shares any meaning with the answer", () => {
  const spring = w("spring", "n. 春天；彈簧 | n. 泉水");
  const fountain = w("fountain", "n. 泉水"); // 泉水 is a *secondary* sense of spring
  const clean1 = w("summer", "n. 夏天");
  const clean2 = w("winter", "n. 冬天");
  const atlas = atlasOf([spring, fountain, clean1, clean2]);
  const options = distractors(atlas, spring, "meaning", 1);
  assert.ok(options.includes(spring.id), "the correct answer is always present");
  assert.ok(!options.includes(fountain.id), "a word meaning 泉水 must not be a distractor for spring");
});

test("never offers two distractors that share a meaning", () => {
  const spring = w("spring", "n. 春天");
  const car = w("car", "n. 小汽車；轎車");
  const automobile = w("automobile", "n. 轎車"); // shares 轎車 with car, different full gloss
  const book = w("book", "n. 書本");
  const atlas = atlasOf([spring, car, automobile, book]);
  const options = distractors(atlas, spring, "meaning", 1);
  assert.ok(!(options.includes(car.id) && options.includes(automobile.id)), "car and automobile share 轎車; only one may appear");
});

function makeAtlas(words: WordRef[], version: number) {
  return {
    ...atlasOf(words.map((word, order) => ({ ...word, order }))),
    id: "toeic",
    version,
    byId: new Map(words.map((word, order) => [word.id, { ...word, order }])),
    img: (ref: WordRef) => ref.media & MEDIA.img ? "test.webp" : null,
  } as Atlas;
}

test("explicit practice IDs stay in the active dataset and a one-word dataset uses self-assessment", () => {
  const book = { ...w("book", "v. 預訂"), id: "book", cefr: -1 };
  const atlas = makeAtlas([book], 1);
  const progress = emptyProgress(atlas.id);
  const session = buildSession(atlas, progress, defaultSettings, { ids: ["some-other-dataset", book.id, book.id] });
  assert.deepEqual(session.newIds, ["book"]);
  assert.deepEqual(session.steps.map((step) => step.kind), ["intro", "recall"]);
});

test("refresh retains recorded answers for still valid options and skips graded questions whose options became invalid", () => {
  const book = w("book", "v. 預訂");
  const invoice = w("invoice", "n. 發票");
  const next = w("negotiate", "v. 協商");
  const atlas = makeAtlas([book, invoice, next], 1);
  const progress = emptyProgress(atlas.id);
  const original = buildSession(atlas, progress, defaultSettings);
  const pending = { correct: true, value: book.id, day: "2026-12-03", options: [{ id: book.id, label: book.zh }] };
  const session: ActiveSession = {
    ...original, index: 0, pending, graded: { [book.id]: Rating.Good },
    steps: [{ id: book.id, kind: "meaning" as const, options: [book.id, invoice.id] }, { id: next.id, kind: "intro" as const }],
  };
  const edited = makeAtlas([{ ...book, zh: "v. 預先訂位" }, invoice, next], 2);
  assert.deepEqual(reconcileSession(edited, session)?.pending, pending);
  const removed = makeAtlas([book, next], 2);
  const resumed = reconcileSession(removed, session);
  assert.deepEqual(resumed?.steps, [{ id: next.id, kind: "intro" }]);
  assert.equal(resumed?.pending, undefined);
  assert.equal(resumed?.graded[book.id], Rating.Good);
});

test("time in the background does not turn a quick answer into Hard", () => {
  const timer = stepTimer(1000, false);
  timer.setHidden(true, 4000);
  assert.equal(timer.elapsed(50000), 3000);
  timer.setHidden(false, 64000);
  assert.equal(timer.elapsed(65000), 4000);
  assert.equal(gradeFor("meaning", true, timer.elapsed(65000), false), Rating.Good);
});

test("thinking with the question on screen still counts as slow", () => {
  const timer = stepTimer(0, false);
  assert.equal(gradeFor("meaning", true, timer.elapsed(10000), false), Rating.Hard);
});

test("a step opened in the background starts timing once it is visible, and repeated events are ignored", () => {
  const timer = stepTimer(0, true);
  assert.equal(timer.elapsed(5000), 0);
  timer.setHidden(false, 5000);
  timer.setHidden(false, 6000);
  timer.setHidden(true, 7000);
  timer.setHidden(true, 9000);
  assert.equal(timer.elapsed(20000), 2000);
});
