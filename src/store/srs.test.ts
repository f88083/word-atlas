import assert from "node:assert/strict";
import { test } from "node:test";
import { isMastered, preview, Rating, review } from "./srs";

const DAY = 86400000;

test("a new card answered Good is scheduled soon, Again sooner", () => {
  const now = Date.UTC(2026, 9, 25);
  const p = preview(undefined, now);
  assert.ok(p[Rating.Again] < p[Rating.Good]);
  assert.ok(p[Rating.Good] <= p[Rating.Easy]);
  const c = review(undefined, Rating.Good, now);
  assert.equal(c.reps, 1);
  assert.equal(c.seen, now);
});

test("repeated successful reviews grow stability until mastered", () => {
  let now = Date.UTC(2026, 9, 25);
  let c = review(undefined, Rating.Good, now);
  for (let i = 0; i < 8 && !isMastered(c); i++) {
    now = Math.max(c.due, now + DAY);
    c = review(c, Rating.Good, now);
  }
  assert.ok(isMastered(c), `stability ${c.s}`);
});

test("a lapse resets progress and counts the lapse", () => {
  let now = Date.UTC(2026, 9, 25);
  let c = review(undefined, Rating.Good, now);
  for (let i = 0; i < 5; i++) {
    now = Math.max(c.due, now + DAY);
    c = review(c, Rating.Good, now);
  }
  const before = c.s;
  c = review(c, Rating.Again, c.due);
  assert.equal(c.lapses, 1);
  assert.ok(c.s < before);
  assert.equal(isMastered(c), false);
});

function inZone(zone: string, run: () => void) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    run();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

const again = (first: Date, second: Date) => review(review(undefined, Rating.Good, first.getTime()), Rating.Good, second.getTime());

for (const zone of ["Asia/Taipei", "America/New_York", "UTC"]) {
  test(`days between reviews turn over at local midnight in ${zone}`, () => inZone(zone, () => {
    assert.equal(again(new Date(2026, 11, 30, 9, 0), new Date(2026, 11, 31, 7, 55)).el, 1);
    assert.equal(again(new Date(2026, 11, 30, 23, 50), new Date(2026, 11, 31, 0, 10)).el, 1);
    assert.equal(again(new Date(2026, 11, 30, 7, 50), new Date(2026, 11, 30, 8, 10)).el, 0);
    assert.equal(again(new Date(2026, 11, 30, 18, 50), new Date(2026, 11, 30, 19, 10)).el, 0);
  }));
}

test("stored times and button intervals stay in real time", () => inZone("Asia/Taipei", () => {
  const now = new Date(2026, 11, 31, 7, 55).getTime();
  const first = review(undefined, Rating.Good, now);
  assert.equal(first.last, now);
  assert.equal(first.due, now + 10 * 60000);
  const later = now + DAY;
  const second = review(first, Rating.Good, later);
  assert.equal(second.last, later);
  assert.equal(second.due, later + second.sd * DAY);
  assert.equal(preview(first, later)[Rating.Good], second.due - later);
}));

test("a clock moved back to the previous day does not break a review", () => inZone("Asia/Taipei", () => {
  assert.equal(again(new Date(2026, 11, 31, 0, 10), new Date(2026, 11, 30, 23, 50)).el, 0);
}));
