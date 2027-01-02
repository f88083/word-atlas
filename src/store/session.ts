import type { Atlas, WordRef } from "../atlas/types";
import { MEDIA } from "../atlas/types";
import { hashSeed, normalize, shuffle } from "../lib/text";
import { isMastered, review, Rating, type Grade } from "./srs";
import { bumpDay, dayKey, store, type ActiveSession, type Progress, type QuizKind, type Settings, type Step } from "./store";

export function dueIds(p: Progress, now = Date.now()) {
  return Object.entries(p.cards)
    .filter(([, c]) => c.due <= now)
    .sort((a, b) => a[1].due - b[1].due)
    .map(([id]) => id);
}

export function newToday(p: Progress) {
  return p.days[dayKey()]?.n ?? 0;
}

/** Next unseen words along the learning path, starting at the learner's level. */
export function nextNew(atlas: Atlas, p: Progress, settings: Settings, count: number) {
  const out: string[] = [];
  const pass = (from: number) => {
    for (const w of atlas.words) {
      if (out.length >= count) return;
      if ((w.cefr < from && w.cefr >= 0) || p.cards[w.id] || out.includes(w.id)) continue;
      out.push(w.id);
    }
  };
  pass(settings.startLevel);
  if (out.length < count) pass(0);
  return out;
}

export function todayPlan(atlas: Atlas, p: Progress, s: Settings) {
  const due = dueIds(p).filter((id) => atlas.byId.has(id));
  const newLeft = Math.max(0, s.dailyNew - newToday(p));
  const fresh = nextNew(atlas, p, s, newLeft);
  return { due, fresh, minutes: Math.max(1, Math.round(due.length * 0.25 + fresh.length * 0.9)) };
}

function quizKind(ref: WordRef, p: Progress, s: Settings, salt: number): QuizKind {
  const c = p.cards[ref.id];
  const hasImg = !!(ref.media & MEDIA.img);
  const roll = hashSeed(ref.id + salt) % 100;
  if (!c || c.s < 2) {
    if (hasImg && roll < 45) return "picture";
    return roll < 80 ? "meaning" : "listen";
  }
  if (s.spell && (c.s >= 4 || roll < 35)) return roll < 75 ? "spell" : hasImg ? "picture" : "listen";
  return roll < 50 ? "listen" : hasImg ? "picture" : "meaning";
}

/** Distinct meaning segments of a zh gloss (senses and sub-meanings), with pos tags stripped. */
function senses(zh: string): Set<string> {
  return new Set(zh.split(/[｜|；;，,]/).map((s) => normalize(s.trim().replace(/^[a-z.]+\s*/, ""))).filter(Boolean));
}

/** Distractors that look plausible: same level, similar spelling or length, different meaning. */
export function distractors(atlas: Atlas, ref: WordRef, kind: QuizKind, seed: number) {
  const target = normalize(ref.word);
  const refSenses = senses(ref.zh);
  const scored: [number, WordRef][] = [];
  const pool = atlas.words;
  const start = Math.max(0, ref.order - 400);
  for (let i = start; i < Math.min(pool.length, ref.order + 400); i++) {
    const w = pool[i];
    if (w.id === ref.id || normalize(w.word) === target) continue;
    if ([...senses(w.zh)].some((s) => refSenses.has(s))) continue; // shares a meaning with the answer
    let score = hashSeed(w.id + seed) % 100;
    if (kind === "listen" || kind === "picture") {
      if (w.word[0]?.toLowerCase() === target[0]) score += 120;
      score += Math.max(0, 60 - Math.abs(w.word.length - target.length) * 20);
    } else {
      if (w.cefr === ref.cefr) score += 40;
      if (w.zh.split(" ")[0] === ref.zh.split(" ")[0]) score += 60; // same part of speech
    }
    scored.push([score, w]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const seen = new Set<string>();
  const picks: string[] = [];
  for (const [, w] of scored) {
    const keys = [...senses(w.zh), normalize(w.word)];
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    picks.push(w.id);
    if (picks.length === 3) break;
  }
  return shuffle([ref.id, ...picks], seed);
}

function withOptions(atlas: Atlas, id: string, kind: QuizKind, seed: number, retry?: boolean): Step & { kind: QuizKind } {
  if (kind === "spell" || kind === "recall") return { id, kind, retry };
  const options = distractors(atlas, atlas.byId.get(id)!, kind, seed);
  return options.length < 2 ? { id, kind: "recall", retry } : { id, kind, options, retry };
}

export function buildSession(atlas: Atlas, p: Progress, s: Settings, opts?: { ids?: string[]; reviewOnly?: boolean }): ActiveSession {
  const seed = Date.now();
  const plan = todayPlan(atlas, p, s);
  const ids = opts?.ids && [...new Set(opts.ids)].filter((id) => atlas.byId.has(id));
  const reviewIds = ids ? ids.filter((id) => p.cards[id]) : plan.due.slice(0, 120);
  const newIds = ids ? ids.filter((id) => !p.cards[id]) : opts?.reviewOnly ? [] : plan.fresh;
  const steps: Step[] = [];
  const quiz = (id: string, salt: number): Step => {
    const ref = atlas.byId.get(id)!;
    const kind = quizKind(ref, p, s, seed + salt);
    return withOptions(atlas, id, kind, seed + salt);
  };
  // Reviews first while attention is fresh, then new words in small groups:
  // meet five, then recall those five in a different order.
  reviewIds.forEach((id, i) => steps.push(quiz(id, i)));
  for (let g = 0; g < newIds.length; g += 5) {
    const group = newIds.slice(g, g + 5);
    group.forEach((id) => steps.push({ id, kind: "intro" }));
    shuffle(group, seed + g).forEach((id, i) => steps.push(quiz(id, 1000 + g + i)));
  }
  return { id: `s${seed}-${Math.random().toString(36).slice(2)}`, started: seed, steps, index: 0, graded: {}, newIds, reviewIds, contentVersion: atlas.version };
}

export function startSession(atlas: Atlas, expected: ActiveSession | null, opts?: { ids?: string[]; reviewOnly?: boolean }) {
  return store.commit((progress) => {
    if ((progress.session?.id ?? null) !== (expected?.id ?? null)) return null;
    const next = buildSession(atlas, progress, store.get().settings, opts);
    return next.steps.length ? { ...progress, session: next } : null;
  }, atlas.id, `start:${expected?.id ?? "new"}`);
}

function validOptions(atlas: Atlas, step: Step & { kind: QuizKind }) {
  const ids = step.options ?? [];
  if (ids.length < 2 || !ids.includes(step.id)) return false;
  const seenWords = new Set<string>();
  const seenSenses = new Set<string>();
  for (const id of ids) {
    const option = atlas.byId.get(id);
    if (!option) return false;
    const word = normalize(option.word);
    const meanings = [...senses(option.zh)];
    if (seenWords.has(word) || meanings.some((meaning) => seenSenses.has(meaning))) return false;
    seenWords.add(word);
    meanings.forEach((meaning) => seenSenses.add(meaning));
  }
  return true;
}

export function reconcileSession(atlas: Atlas, session: ActiveSession | null): ActiveSession | null {
  if (!session || session.finished || session.contentVersion === atlas.version) return session;
  const steps = session.steps.slice(0, session.index);
  let pending = session.pending;
  for (const [offset, step] of session.steps.slice(session.index).entries()) {
    const ref = atlas.byId.get(step.id);
    const answered = offset === 0 && !!pending;
    if (!ref) {
      if (answered) pending = undefined;
      continue;
    }
    const missingPicture = step.kind === "picture" && !atlas.img(ref);
    const invalid = step.kind !== "intro" && step.kind !== "spell" && step.kind !== "recall" && !validOptions(atlas, step);
    if ((missingPicture || invalid) && answered) {
      pending = undefined;
      continue;
    }
    steps.push(
      step.kind !== "intro" && (missingPicture || invalid)
        ? withOptions(atlas, step.id, missingPicture ? "meaning" : step.kind, session.started + offset, step.retry)
        : step,
    );
  }
  const finished = session.index >= steps.length ? Date.now() : undefined;
  if (finished && !Object.keys(session.graded).length) return null;
  return { ...session, steps, pending, finished, contentVersion: atlas.version };
}

export function fallbackListen(atlas: Atlas, session: ActiveSession) {
  return store.commit((p) => {
    if (p.session?.id !== session.id || p.session.index !== session.index || p.session.pending || p.session.finished) return null;
    const step = p.session.steps[session.index];
    if (step.kind !== "listen") return null;
    const steps = [...p.session.steps];
    steps[session.index] = withOptions(atlas, step.id, "meaning", Date.now(), step.retry);
    return { ...p, session: { ...p.session, steps } };
  }, atlas.id, `listen:${session.id}:${session.index}`);
}

/** Milliseconds a step has been on screen. Time in the background is left out, so stepping away is not graded as slow. */
export function stepTimer(now: number, hidden: boolean) {
  let shown = 0;
  let since = hidden ? null : now;
  const elapsed = (at: number) => shown + (since === null ? 0 : at - since);
  return {
    elapsed,
    setHidden(next: boolean, at: number) {
      if (next === (since === null)) return;
      shown = elapsed(at);
      since = next ? null : at;
    },
  };
}

export function gradeFor(kind: QuizKind, correct: boolean, ms: number, hinted: boolean): Grade {
  if (!correct) return Rating.Again;
  if (kind === "recall") return Rating.Good;
  if (hinted) return Rating.Hard;
  const slow = kind === "spell" ? 20000 : 9000;
  const fast = kind === "spell" ? 6000 : 2500;
  if (ms > slow) return Rating.Hard;
  if (ms < fast && kind === "spell") return Rating.Easy;
  return Rating.Good;
}

/** Apply an answer. Only the first attempt for a word in a session updates memory and stats. */
export function answer(atlas: Atlas, session: ActiveSession, step: Step & { kind: QuizKind }, correct: boolean, grade: Grade, value: string, at = Date.now()) {
  const { settings } = store.get();
  const date = dayKey(new Date(at));
  return store.commit((p) => {
    const sess = p.session;
    const current = sess?.steps[sess.index];
    if (!sess || sess.id !== session.id || sess.index !== session.index || sess.pending || sess.finished ||
        current?.id !== step.id || current.kind !== step.kind || !atlas.byId.has(step.id)) return null;
    const options = step.options?.map((id) => {
      const option = atlas.byId.get(id)!;
      return { id, label: step.kind === "meaning" ? option.zh : option.word };
    });
    let next: Progress = { ...p, session: { ...sess, pending: { correct, value, day: date, options } } };
    const first = !(step.id in sess.graded) && !step.retry;
    if (first) {
      next = {
        ...next,
        cards: { ...next.cards, [step.id]: review(p.cards[step.id], grade, at, settings.retention) },
        session: { ...next.session!, introTime: undefined, graded: { ...sess.graded, [step.id]: grade } },
        mistakes: correct ? next.mistakes : [step.id, ...next.mistakes.filter((x) => x !== step.id)].slice(0, 300),
      };
      for (const [day, seconds] of Object.entries(sess.introTime ?? {}))
        next = bumpDay(next, { t: seconds }, day);
      next = bumpDay(next, { r: 1, c: correct ? 1 : 0, n: sess.newIds.includes(step.id) ? 1 : 0 }, date);
    }
    if (!correct) {
      // Practise it again a few steps later in another format; never re-graded.
      const steps = [...next.session!.steps];
      const retries = steps.filter((x) => x.id === step.id && "retry" in x && x.retry).length;
      if (retries < 2) {
        const ref = atlas.byId.get(step.id)!;
        const kind: QuizKind = step.kind === "meaning" ? (ref.media & MEDIA.img ? "picture" : "listen") : "meaning";
        const at = Math.min(steps.length, sess.index + 4);
        steps.splice(at, 0, withOptions(atlas, step.id, kind, Date.now(), true));
        next = { ...next, session: { ...next.session!, steps } };
      }
    }
    return next;
  }, atlas.id, `answer:${session.id}:${session.index}`);
}

/** Move to the next step; `seconds` is time spent on this step, capped so idle tabs don't inflate stats. */
export function advance(atlas: Atlas, expected: ActiveSession, seconds: number) {
  return store.commit((p) => {
    const s = p.session;
    if (!s || s.id !== expected.id || s.index !== expected.index || s.finished ||
        !s.steps[s.index] || (s.steps[s.index].kind !== "intro" && !s.pending)) return null;
    const index = s.index + 1;
    const finished = index >= s.steps.length ? Date.now() : undefined;
    const t = Math.max(0, Math.min(90, Math.round(seconds)));
    const day = s.pending?.day ?? dayKey();
    const next = { ...s, index, pending: undefined, finished };
    if (s.steps[s.index].kind === "intro" && !Object.keys(s.graded).length) {
      const introTime = { ...s.introTime, [day]: (s.introTime?.[day] ?? 0) + t };
      return { ...p, session: { ...next, introTime } };
    }
    return { ...bumpDay(p, { t }, day), session: next };
  }, atlas.id, `advance:${expected.id}:${expected.index}`);
}

export function sessionStats(s: ActiveSession) {
  const graded = Object.values(s.graded);
  const correct = graded.filter((g) => g !== Rating.Again).length;
  return { total: graded.length, correct, accuracy: graded.length ? Math.round((correct / graded.length) * 100) : 0 };
}

export const masteredCount = (atlas: Atlas, p: Progress) =>
  Object.entries(p.cards).filter(([id, card]) => atlas.byId.has(id) && isMastered(card)).length;
