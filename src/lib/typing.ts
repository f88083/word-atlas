import { shuffle } from "./text";

/** Pick up to `n` practice words from anywhere in the pool: shuffle first, then take. */
export function practiceBatch(pool: string[], seed: number, n = 10): string[] {
  return shuffle(pool, seed).slice(0, n);
}

/** Normalize the typography mobile keyboards commonly substitute. */
export const clean = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑–—]/g, "-")
    .replace(/\s/g, " ");
export const same = (a: string, b: string) =>
  clean(a).toLowerCase() === clean(b).toLowerCase();

/**
 * Clamp spelling input to the visible slot count so trailing keys cannot invisibly fail submission.
 * On overflow, drop stray spaces first: grading ignores them, so they must not push out letters.
 * Text that fits stays as typed, because rewriting it would move the caret during an edit.
 */
export function clampSpellInput(raw: string, target: string): string {
  const text = raw.normalize("NFC");
  const slots = Array.from(target.normalize("NFC")).length;
  if (Array.from(text).length <= slots) return text;
  return Array.from(text.trimStart().replace(/\s+/g, " ")).slice(0, slots).join("");
}

/** Use normalized Unicode code points consistently for scoring and highlighting. */
export function correctCharacterCount(value: string, target: string) {
  const expected = Array.from(clean(target));
  return Array.from(clean(value)).filter((char, index) =>
    same(char, expected[index] || ""),
  ).length;
}

/** Count newly inserted characters, including replacements, without rewarding deletions. */
export function typingDelta(previous: string, next: string, target: string) {
  const before = Array.from(clean(previous));
  const after = Array.from(clean(next));
  const expected = Array.from(clean(target));
  let prefix = 0;
  while (
    prefix < before.length &&
    prefix < after.length &&
    before[prefix] === after[prefix]
  ) prefix++;
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) suffix++;
  const added = after.slice(prefix, after.length - suffix);
  let correct = 0;
  for (let i = 0; i < added.length; i++) {
    if (same(added[i], expected[prefix + i] || "")) correct++;
  }
  return { total: added.length, correct };
}

export interface TypingTotals { typed: number; correct: number; accepted: number; ms: number; items: number }

/**
 * Add a completed item to the round. Time runs from when the item was shown, not from the first
 * input event: suggestions, swipes and pastes insert a whole word at once and would take no time.
 */
export function settleItem(
  totals: TypingTotals,
  item: { typed: number; correct: number; shownAt: number },
  final: string,
  target: string,
  now: number,
): TypingTotals {
  return {
    typed: totals.typed + item.typed,
    correct: totals.correct + item.correct,
    accepted: totals.accepted + correctCharacterCount(final, target),
    ms: totals.ms + (now - item.shownAt),
    items: totals.items + 1,
  };
}

/** Standard WPM uses 5 characters per word, not the number of vocabulary cards. */
export function typingMetrics(
  correctCharacters: number,
  attemptedCharacters: number,
  acceptedCharacters: number,
  elapsedMs: number,
) {
  const finiteNonnegative = (n: number) => Number.isFinite(n) ? Math.max(0, n) : 0;
  const attempted = finiteNonnegative(attemptedCharacters);
  const correct = Math.min(finiteNonnegative(correctCharacters), attempted);
  const accepted = finiteNonnegative(acceptedCharacters);
  const duration = finiteNonnegative(elapsedMs);
  return {
    accuracy: attempted ? Math.round((correct / attempted) * 100) : 100,
    wpm: duration >= 1000 ? Math.round(accepted / 5 / (duration / 60000)) : 0,
  };
}
