import { Headphones, Keyboard, RotateCcw, Type } from "lucide-react";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PracticeGuardContext, prefetch, useAtlas } from "../atlas/context";
import type { Entry } from "../atlas/types";
import { play, stopAudio } from "../lib/audio";
import { cue } from "../lib/sound";
import { hashSeed } from "../lib/text";
import { clean, correctCharacterCount, practiceBatch, same, typingDelta, typingMetrics } from "../lib/typing";
import { saveTypingRound, useStore, type TypingRound } from "../store/store";
import { AmbiencePicker } from "../ui/Ambience";
import { Illustration } from "../ui/Illustration";

type Mode = TypingRound["mode"];
type Source = "recent" | "mistakes" | "saved" | "path";

const MODES: [Mode, string, string, typeof Type][] = [
  ["word", "单词", "看图写出单词", Type],
  ["sentence", "例句", "照着抄写，练出手感", Keyboard],
  ["dictation", "听写", "只听声音，写下整句", Headphones],
];
const SOURCES: [Source, string][] = [
  ["recent", "最近学过"],
  ["mistakes", "错词本"],
  ["saved", "收藏"],
  ["path", "学习路线"],
];

export function Practice() {
  const atlas = useAtlas();
  const progress = useStore((s) => s.progress);
  const startLevel = useStore((s) => s.settings.startLevel);
  const [mode, setMode] = useState<Mode>("word");
  const [source, setSource] = useState<Source>(() => Object.keys(progress.cards).some((id) => atlas.byId.has(id)) ? "recent" : "path");
  const [round, setRound] = useState<{ entries: Entry[]; key: number } | null>(null);
  const [incomplete, setIncomplete] = useState<{ ids: string[]; entries: Entry[] }>();
  const [loading, setLoading] = useState(false);
  const [finished, setFinished] = useState(false);
  const readOnly = useStore((s) => s.readOnly);
  const guard = useContext(PracticeGuardContext);
  useLayoutEffect(() => {
    guard(!!round && !finished);
    return () => guard(false);
  }, [guard, round, finished]);

  const pool = useMemo(() => {
    const learned = Object.entries(progress.cards)
      .sort((a, b) => (b[1].last ?? 0) - (a[1].last ?? 0))
      .map(([id]) => id);
    const atLevel = atlas.words.filter((word) => word.cefr >= startLevel);
    const path = (atLevel.length ? atLevel : atlas.words).slice(0, 400).map((word) => word.id);
    const ids = source === "recent" ? learned : source === "mistakes" ? progress.mistakes : source === "saved" ? progress.bookmarks : path;
    return [...new Set(ids)].filter((id) => atlas.byId.has(id));
  }, [atlas, progress.cards, progress.mistakes, progress.bookmarks, source, startLevel]);

  const begin = (entries: Entry[]) => {
    setIncomplete(undefined);
    setFinished(false);
    setRound({ entries, key: Date.now() });
  };

  const start = async (ids = practiceBatch(pool, hashSeed(String(Date.now())))) => {
    if (loading || readOnly) return;
    setLoading(true);
    setRound(null);
    const entries = (await prefetch(atlas, ids)).filter((e): e is Entry => !!e && (mode === "word" || e.ex.length > 0));
    setLoading(false);
    if (entries.length < ids.length) setIncomplete({ ids, entries });
    else if (entries.length) begin(entries);
  };

  if (round) return <TypingRound key={round.key} mode={mode} entries={round.entries}
    onExit={() => setRound(null)} onAgain={() => start()} onDone={() => setFinished(true)} />;

  const best = progress.typing.filter((t) => t.mode === mode).reduce((m, t) => Math.max(m, t.wpm), 0);
  return (
    <div className="page practice">
      <header className="page-head">
        <p className="eyebrow">练习 · Typing Studio</p>
        <h1 className="display">让手，也记住它们。</h1>
        <p className="lede">打字只练拼写和手感，不会改动记忆进度。</p>
      </header>
      <div className="practice-grid">
        <section className="panel">
          <h3 className="eyebrow">模式</h3>
          <div className="mode-cards">
            {MODES.map(([k, name, desc, Icon]) => (
              <button key={k} className={`mode-card ${mode === k ? "is-on" : ""}`} onClick={() => { setMode(k); setIncomplete(undefined); }} disabled={loading} aria-pressed={mode === k}>
                <Icon size={22} strokeWidth={1.7} />
                <b>{name}</b>
                <small>{desc}</small>
              </button>
            ))}
          </div>
          <h3 className="eyebrow">词来自</h3>
          <div className="segmented segmented-wide">
            {SOURCES.map(([k, label]) => (
              <button key={k} className={source === k ? "is-on" : ""} onClick={() => { setSource(k); setIncomplete(undefined); }} disabled={loading} aria-pressed={source === k}>
                {label}
              </button>
            ))}
          </div>
          <p className="muted">
            {pool.length
              ? source === "path"
                ? "从学习路线的前 400 个词里随机抽 10 个。"
                : `可练 ${pool.length} 个词，每轮随机 10 个。`
              : "这里还没有词，先去学几个，或换个来源。"}
          </p>
          {incomplete ? <div className="data-actions">
            <p role="status">預計 {incomplete.ids.length} 題，已載入 {incomplete.entries.length} 題。</p>
            <button className="btn btn-ghost" disabled={loading || readOnly} onClick={() => start(incomplete.ids)}>重新嘗試</button>
            {!!incomplete.entries.length && <button className="btn btn-primary" disabled={loading || readOnly} onClick={() => begin(incomplete.entries)}>先練 {incomplete.entries.length} 題</button>}
          </div> : <button className="btn btn-primary btn-xl" onClick={() => start()} disabled={!pool.length || loading || readOnly}>
            {loading ? "載入中…" : "开始一轮"}
          </button>}
        </section>
        <section className="panel practice-side">
          <img src={`${import.meta.env.BASE_URL}brand/${mode === "dictation" ? "listen" : "typing"}.webp`} alt="" />
          <dl className="mini-stats">
            <div>
              <dt>最佳速度</dt>
              <dd>
                {best}
                <small>WPM</small>
              </dd>
            </div>
            <div>
              <dt>完成轮次</dt>
              <dd>{progress.typing.filter((round) => round.mode === mode).length}</dd>
            </div>
          </dl>
          <p className="muted">WPM 按标准每 5 个字符计 1 词，只统计正确输入。</p>
        </section>
      </div>
    </div>
  );
}

function TypingRound({ mode, entries, onExit, onAgain, onDone }: { mode: Mode; entries: Entry[]; onExit: () => void; onAgain: () => void; onDone: () => void }) {
  const atlas = useAtlas();
  const settings = useStore((s) => s.settings);
  const [i, setI] = useState(0);
  const [value, setValue] = useState("");
  const totals = useRef({ typed: 0, correct: 0, accepted: 0, ms: 0, items: 0 });
  const item = useRef({ typed: 0, correct: 0 });
  const [done, setDone] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [locked, setLocked] = useState(false);
  const readOnly = useStore((s) => s.readOnly);
  const resetSequence = useStore((s) => s.progress.resetSequence);
  const roundResetSequence = useRef(resetSequence);
  const wasReset = resetSequence !== roundResetSequence.current;
  const started = useRef<number | null>(null);
  const settling = useRef(false);
  const saving = useRef(false);
  const roundAt = useRef(Date.now());
  const timer = useRef<number | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  const e = entries[i];
  const target = mode === "word" ? e.w : e.ex[0].en;

  useEffect(() => {
    if (wasReset) {
      window.clearTimeout(timer.current);
      return;
    }
    setValue("");
    setLocked(false);
    settling.current = false;
    item.current = { typed: 0, correct: 0 };
    started.current = null;
    if (mode === "dictation") void play(atlas.audio(e, "ex"), e.ex[0].en, settings.accent);
    if (mode === "word" && settings.autoplay) void play(atlas.audio(e, settings.accent), e.w, settings.accent);
    return () => stopAudio();
  }, [i, wasReset]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!locked) input.current?.focus(); }, [locked]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const save = async () => {
    if (saving.current) return;
    if (totals.current.items === 0) {
      setDone(true);
      onDone();
      return;
    }
    saving.current = true;
    const t = totals.current;
    const metrics = typingMetrics(t.correct, t.typed, t.accepted, t.ms);
    const result = await saveTypingRound(atlas.id, roundAt.current, {
      mode, items: t.items, wpm: metrics.wpm, accuracy: metrics.accuracy,
    }, roundResetSequence.current);
    saving.current = false;
    setSaveFailed(result === "failed");
    if (result === "saved") {
      setDone(true);
      onDone();
    }
  };

  const finishItem = (final?: string) => {
    if (settling.current || readOnly) return;
    settling.current = true;
    setLocked(true);
    if (final !== undefined) {
      const t = totals.current;
      totals.current = {
        typed: t.typed + item.current.typed,
        correct: t.correct + item.current.correct,
        accepted: t.accepted + correctCharacterCount(final, target),
        ms: t.ms + (started.current === null ? 0 : performance.now() - started.current),
        items: t.items + 1,
      };
      if (settings.sfx) void cue("correct");
    }
    if (i + 1 >= entries.length) void save();
    else timer.current = window.setTimeout(() => setI(i + 1), final === undefined ? 0 : 260);
  };

  const onChange = (next: string) => {
    if (settling.current || readOnly) return;
    if (started.current === null && next) started.current = performance.now();
    const delta = typingDelta(value, next, target);
    if (settings.sfx && delta.total > 0) void cue("key");
    item.current.typed += delta.total;
    item.current.correct += delta.correct;
    setValue(next);
    if (clean(next).length >= clean(target).length && same(next.trimEnd(), target)) finishItem(next);
  };

  const t = totals.current;
  const m = typingMetrics(t.correct + (locked ? 0 : item.current.correct), t.typed + (locked ? 0 : item.current.typed), t.accepted, t.ms);
  const chars = Array.from(target);
  const typed = Array.from(value);

  if (!done && wasReset)
    return (
      <div className="page practice">
        <section className="panel typing-done">
          <p role="status">詞庫進度已重設，這輪練習已結束。</p>
          <button className="btn btn-ghost" onClick={onExit}>返回</button>
        </section>
      </div>
    );

  if (done)
    return (
      <div className="page practice">
        <section className="panel typing-done">
          <p className="eyebrow">本轮完成</p>
          <h1 className="display">
            {m.wpm} <small>WPM</small>
          </h1>
          <p className="lede">{t.items ? `准确率 ${m.accuracy}% · ${t.items} 项` : "這輪沒有完成的題目。"}</p>
          <div className="summary-actions">
            <button className="btn btn-ghost" onClick={onExit}>
              返回
            </button>
            <button className="btn btn-primary btn-xl" onClick={onAgain} autoFocus>
              <RotateCcw size={18} /> 再来一轮
            </button>
          </div>
        </section>
      </div>
    );

  return (
    <div className="page practice typing">
      <header className="typing-top">
        <button className="btn btn-ghost" onClick={onExit}>
          结束
        </button>
        <AmbiencePicker />
        <div className="learn-progress">
          <span style={{ width: `${(i / entries.length) * 100}%` }} />
        </div>
        <span className="typing-meter">
          <b>{m.wpm}</b> WPM · <b>{m.accuracy}%</b>
        </span>
      </header>
      <section className="typing-stage" onClick={() => input.current?.focus()}>
        {mode === "word" && (
          <div className="typing-cue">
            <Illustration src={atlas.img(e)} word={e.w} topic={0} eager />
            <p>
              <span className="pos">{e.senses[0].pos}</span> {e.senses[0].zh}
            </p>
          </div>
        )}
        {mode !== "word" && (
          <p className="typing-zh">
            {mode === "dictation" && (
              <button className="link" onClick={() => play(atlas.audio(e, "ex"), e.ex[0].en, settings.accent)}>
                再听一遍
              </button>
            )}
            {e.ex[0].zh}
          </p>
        )}
        <p className={`typing-text ${mode === "word" ? "is-word" : ""} ${mode === "dictation" ? "is-hidden" : ""}`} lang="en" aria-hidden="true">
          {chars.map((ch, k) => {
            const t = typed[k];
            const cls = t === undefined ? (k === typed.length ? "is-caret" : "") : same(t, ch) ? "is-ok" : "is-bad";
            const show = mode === "dictation" && t === undefined ? (ch === " " ? " " : /[A-Za-z]/.test(ch) ? "·" : ch) : ch;
            return (
              <span key={k} className={cls}>
                {show}
              </span>
            );
          })}
        </p>
        <input
          ref={input}
          readOnly={locked || readOnly}
          className="typing-input"
          value={value}
          onChange={(ev) => onChange(ev.target.value)}
          autoFocus
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          aria-label="在这里输入"
        />
        <p className="muted typing-help">
          {mode === "dictation" ? "听不清可以点「再听一遍」。" : "直接开始输入，全部正确后自动进入下一项。"} 第 {i + 1}/{entries.length} 项
        </p>
      </section>
      {((mode === "dictation" && !locked) || saveFailed) && (
        <div className="typing-actions">
          {mode === "dictation" && !locked && (
            <button className="btn btn-ghost" type="button" disabled={readOnly} onClick={() => finishItem()}>跳過這題</button>
          )}
          {saveFailed && <button className="btn btn-ghost" type="button" onClick={save}>儲存失敗，重新嘗試</button>}
        </div>
      )}
    </div>
  );
}
