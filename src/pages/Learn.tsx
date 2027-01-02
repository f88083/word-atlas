import { ArrowRight, Check, Lightbulb, RotateCcw, Share2, Volume2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { prefetch, useAtlas, useEntry } from "../atlas/context";
import type { Entry, WordRef } from "../atlas/types";
import { play, stopAudio } from "../lib/audio";
import { burst } from "../lib/burst";
import { cue } from "../lib/sound";
import { go } from "../lib/router";
import { gap, normalize } from "../lib/text";
import { clampSpellInput } from "../lib/typing";
import { answer, advance, fallbackListen, gradeFor, reconcileSession, sessionStats, startSession, stepTimer } from "../store/session";
import { Rating } from "../store/srs";
import { store, useStore, type ActiveSession, type QuizKind, type Step } from "../store/store";
import { EntryView, Highlight } from "../ui/EntryView";
import { Illustration } from "../ui/Illustration";
import { Galaxy } from "../galaxy/Galaxy";
import { AmbiencePicker } from "../ui/Ambience";
import { Ring } from "../ui/Ring";
import { Speak } from "../ui/Speak";
import { toast } from "../ui/Toast";
import { shareSession } from "../ui/shareSession";

export function Learn() {
  const atlas = useAtlas();
  const session = useStore((s) => s.progress.session);
  const [ready, setReady] = useState(false);

  const readOnly = useStore((s) => s.readOnly);
  const saveError = useStore((s) => s.saveError);
  const visited = useRef(false);
  const initialize = async () => {
    const existing = store.get().progress.session;
    if (existing) visited.current = true;
    if (existing && !existing.finished && existing.contentVersion !== atlas.version) {
      const result = await store.commit((progress) =>
        progress.session?.id === existing.id
          ? { ...progress, session: reconcileSession(atlas, progress.session) }
          : null, atlas.id);
      if (result === "saved" && !store.get().progress.session) go({ page: "today" }, null, true);
    } else if (!existing) {
      if (!visited.current && !readOnly) {
        const result = await startSession(atlas, null);
        if (result === "failed") return;
      }
      if (!store.get().progress.session) go({ page: "today" }, null, true);
    }
    visited.current = true;
  };
  useEffect(() => {
    if (readOnly) return;
    void initialize();
  }, [atlas, session?.id, session?.contentVersion, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  const ids = useMemo(() => [...new Set(session?.steps.map((s) => s.id) ?? [])], [session?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ids.length) return;
    let live = true;
    // Load the first chunk before rendering, the rest in the background.
    prefetch(atlas, ids.slice(0, 6)).then(() => live && setReady(true));
    void prefetch(atlas, ids);
    return () => {
      live = false;
    };
  }, [atlas, ids]);

  useEffect(() => () => stopAudio(), []);

  if (readOnly) return <div className="learn learn-loading"><button className="btn btn-ghost" onClick={() => go({ page: "today" })}>返回今日</button></div>;
  if (saveError && (!session || session.contentVersion !== atlas.version))
    return <div className="learn learn-loading"><button className="btn btn-ghost" onClick={initialize}>儲存失敗，重新嘗試</button></div>;
  if (session && !session.finished && session.contentVersion !== atlas.version) return <div className="learn learn-loading"><span className="spinner" /></div>;
  if (!session || (!ready && !session.finished)) return <div className="learn learn-loading"><span className="spinner" /></div>;
  if (session.finished || session.index >= session.steps.length) return Object.keys(session.graded).length
    ? <Summary session={session} />
    : <div className="learn learn-loading"><button className="btn btn-primary" onClick={() => go({ page: "today" }, null, true)}>返回今日</button></div>;
  return <Runner session={session} />;
}

function Runner({ session }: { session: ActiveSession }) {
  const step = session.steps[session.index];
  const total = session.steps.length;
  const exit = () => {
    stopAudio();
    go({ page: "today" });
  };
  return (
    <div className="learn">
      <header className="learn-top">
        <button className="icon-btn" onClick={exit} aria-label="暫停並返回">
          <X size={22} />
        </button>
        <div className="learn-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={session.index}>
          <span style={{ width: `${(session.index / total) * 100}%` }} />
        </div>
        <span className="learn-count">
          {session.index + 1}
          <small>/{total}</small>
        </span>
        <AmbiencePicker />
      </header>
      <main className="learn-stage" key={`${session.id}-${session.index}`}>
        {step.kind === "intro" ? <Intro step={step} session={session} /> : <Quiz step={step as Step & { kind: QuizKind }} session={session} />}
      </main>
    </div>
  );
}

function useStepTimer() {
  const [timer] = useState(() => stepTimer(performance.now(), document.hidden));
  useEffect(() => {
    const sync = () => timer.setHidden(document.hidden, performance.now());
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [timer]);
  return () => timer.elapsed(performance.now()) / 1000;
}

function Intro({ step, session }: { step: Step; session: ActiveSession }) {
  const atlas = useAtlas();
  const { entry, error, retry } = useEntry(step.id);
  const settings = useStore((s) => s.settings);
  const elapsed = useStepTimer();
  useEffect(() => {
    if (entry && settings.autoplay) void play(atlas.audio(entry, settings.accent), entry.w, settings.accent);
  }, [entry, atlas, settings.autoplay, settings.accent]);
  const [failed, setFailed] = useState(false);
  const next = async () => {
    if (!entry) return;
    stopAudio();
    const saved = await advance(atlas, session, elapsed());
    setFailed(saved === "failed");
    if (saved === "saved" && store.get().settings.sfx) void cue("flip");
  };
  useKeys({ Enter: next, " ": next });
  if (!entry) return error ? <EntryFailure error={error} retry={retry} /> : <span className="spinner" />;
  return (
    <div className="intro">
      <p className="stage-label">
        <span className="dot dot-new" /> 初次見面
      </p>
      <EntryView entry={entry} mode="intro" />
      <footer className="learn-actions">
        <button className="btn btn-primary btn-xl" onClick={next} autoFocus>
          {failed ? "儲存失敗，重新嘗試" : "認識了"} <ArrowRight size={20} />
        </button>
        <span className="hint-keys">
          <kbd>Enter</kbd> 繼續
        </span>
      </footer>
    </div>
  );
}

const KIND_LABEL: Record<QuizKind, string> = {
  meaning: "它是甚麼意思？",
  picture: "看圖，補全這句話",
  listen: "聽，是哪個詞？",
  spell: "拼出這個詞",
  recall: "你還記得這個詞的意思嗎？",
};

function Quiz({ step, session }: { step: Step & { kind: QuizKind }; session: ActiveSession }) {
  const atlas = useAtlas();
  const ref = atlas.byId.get(step.id)!;
  const { entry, error, retry } = useEntry(step.id);
  const settings = useStore((s) => s.settings);
  const pending = session.pending;
  const elapsed = useStepTimer();
  const [hints, setHints] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [retryAction, setRetryAction] = useState<(() => void) | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const initialPending = useRef(!!pending);
  const submitted = useRef(false);
  const spellInputRef = useRef<HTMLInputElement>(null);
  const focusSpellInput = useCallback(() => {
    if (!pending) spellInputRef.current?.focus({ preventScroll: true });
  }, [pending]);
  const options = useMemo(() => pending?.options ?? (step.options ?? []).flatMap((id) => {
    const option = atlas.byId.get(id);
    return option ? [{ id, label: step.kind === "meaning" ? option.zh : option.word }] : [];
  }), [atlas, pending?.options, step.kind, step.options]);

  useEffect(() => {
    if (pending && !initialPending.current && !submitted.current) {
      initialPending.current = true;
      toast("此題已在其他分頁完成");
    }
  }, [pending]);

  const submit = (value: string, correct: boolean) => {
    if (pending || !entry) return;
    const grade = gradeFor(step.kind, correct, elapsed() * 1000, hints > 0);
    const at = Date.now();
    const persist = async () => {
      if (busy.current) return;
      busy.current = true;
      submitted.current = true;
      setSaving(true);
      const result = await answer(atlas, session, step, correct, grade, value, at);
      busy.current = false;
      setSaving(false);
      setRetryAction(result === "failed" ? () => persist : null);
      if (result === "conflict") toast("此題已在其他分頁完成");
      if (result !== "saved") {
        submitted.current = false;
        return;
      }
      if (correct) {
        const el = document.querySelector<HTMLElement>(step.kind === "spell" ? ".slots" : `[data-option="${value}"]`);
        const bounds = el?.getBoundingClientRect();
        if (bounds) burst(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
      }
      if (settings.sfx) void cue(correct ? "correct" : "wrong");
      void play(atlas.audio(entry, settings.accent), entry.w, settings.accent);
    };
    void persist();
  };

  const next = async () => {
    if (busy.current) return;
    busy.current = true;
    stopAudio();
    const result = await advance(atlas, session, elapsed());
    busy.current = false;
    setRetryAction(result === "failed" ? () => next : null);
  };

  const changeListen = useCallback(async () => {
    stopAudio();
    const result = await fallbackListen(atlas, session);
    setRetryAction(result === "failed" ? () => changeListen : null);
  }, [atlas, session]);

  const listen = (rate = 1) => {
    if (!entry) return;
    void play(atlas.audio(entry, settings.accent), entry.w, settings.accent, rate).then((played) => {
      if (played === "unavailable" && !pending) void changeListen();
    });
  };

  useEffect(() => {
    if (step.kind === "listen" && entry && !pending) listen();
  }, [step.kind, entry, atlas, settings.accent, pending]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stopAudio(), []);

  const keys: Record<string, () => void> = {};
  if (pending) {
    keys.Enter = next;
    keys[" "] = next;
  } else if (!saving && !retryAction && step.kind !== "spell" && entry) {
    options.forEach((option, i) => (keys[String(i + 1)] = () => submit(option.id, option.id === ref.id)));
  }
  useKeys(keys);

  if (!entry) return error ? <EntryFailure error={error} retry={retry} /> : <span className="spinner" />;
  const sentence = entry.ex[0] ? gap(entry.ex[0].en, entry.w) : null;

  return (
    <div className={`quiz quiz-${step.kind} ${pending ? (pending.correct ? "is-right" : "is-wrong") : ""}`}>
      <p className="stage-label">
        <span className={`dot ${step.retry ? "dot-retry" : "dot-review"}`} />
        {step.retry ? "再見一面 · " : ""}
        {KIND_LABEL[step.kind]}
      </p>

      <section className="prompt">
        {step.kind === "meaning" && (
          <div className="prompt-word">
            <h2 className="headword" lang="en">
              {entry.w}
            </h2>
            <Speak url={atlas.audio(entry, settings.accent)} text={entry.w} accent={settings.accent} label={<span className="ipa">{settings.accent === "us" ? entry.us || entry.uk : entry.uk || entry.us}</span>} />
          </div>
        )}
        {step.kind === "picture" && (
          <div className="prompt-picture">
            <Illustration src={atlas.img(entry)} word={entry.w} topic={ref.topic} eager />
            <p className="cloze" lang="en">
              {sentence ? (
                <>
                  {sentence.before}
                  <span className="blank">{pending ? sentence.hidden : "　　　"}</span>
                  {sentence.after}
                </>
              ) : (
                entry.senses[0].zh
              )}
            </p>
            {sentence && pending && <p className="cloze-zh">{entry.ex[0].zh}</p>}
          </div>
        )}
        {step.kind === "listen" && (
          <div className="prompt-listen">
            <button className="listen-orb" onClick={() => listen()} aria-label="再聽一遍">
              <Volume2 size={40} strokeWidth={1.6} />
              <span />
            </button>
            <button className="link" onClick={() => listen(0.7)}>
              慢速再聽
            </button>
            {!pending && <button className="link" onClick={changeListen}>聽不到</button>}
          </div>
        )}
        {step.kind === "recall" && <div className="prompt-word">
          <h2 className="headword" lang="en">{entry.w}</h2>
          {(revealed || pending) && <p>{ref.zh}</p>}
        </div>}
        {step.kind === "spell" && <SpellPrompt entry={entry} refw={ref} hints={hints} onSpeak={focusSpellInput} />}
      </section>

      {step.kind === "spell" ? (
        <SpellInput entry={entry} pending={pending} hints={hints} inputRef={spellInputRef} onHint={() => setHints((h) => Math.min(entry.w.length - 1, h + 1))} onSubmit={(v) => submit(v, normalize(v) === normalize(entry.w))} />
      ) : step.kind === "recall" ? (
        <div className="learn-actions">
          {!revealed && !pending && <button className="btn btn-primary" onClick={() => setRevealed(true)}>翻卡</button>}
          {revealed && !pending && <>
            <button className="btn btn-primary" disabled={saving || !!retryAction} onClick={() => submit("good", true)}>記得</button>
            <button className="btn btn-ghost" disabled={saving || !!retryAction} onClick={() => submit("again", false)}>待複習</button>
          </>}
        </div>
      ) : (
        <ul className={`options ${step.kind === "meaning" ? "options-zh" : "options-en"}`}>
          {options.map((o, i) => {
            const isAnswer = o.id === ref.id;
            const chosen = pending?.value === o.id;
            const cls = pending ? (isAnswer ? "is-answer" : chosen ? "is-chosen" : "is-dim") : "";
            return (
              <li key={o.id}>
                <button className={`option ${cls}`} data-option={o.id} onClick={() => submit(o.id, isAnswer)} disabled={!!pending || saving || !!retryAction}>
                  <kbd>{i + 1}</kbd>
                  <span lang={step.kind === "meaning" ? "zh" : "en"}>{o.label}</span>
                  {pending && isAnswer && <Check size={20} className="option-mark" />}
                  {pending && chosen && !isAnswer && <X size={20} className="option-mark" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {retryAction && <div className="learn-actions"><button className="btn btn-ghost" onClick={retryAction}>儲存失敗，重新嘗試</button></div>}
      {pending && <Feedback entry={entry} refw={ref} correct={pending.correct} onNext={next} />}
    </div>
  );
}

function EntryFailure({ error, retry }: { error: string; retry: () => void }) {
  return <div className="learn-actions"><p role="alert">{error}</p><button className="btn btn-ghost" onClick={retry}>重新嘗試</button></div>;
}

function SpellPrompt({ entry, refw, hints, onSpeak }: { entry: Entry; refw: WordRef; hints: number; onSpeak?: () => void }) {
  const atlas = useAtlas();
  const accent = useStore((s) => s.settings.accent);
  const sentence = entry.ex[0] ? gap(entry.ex[0].en, entry.w) : null;
  void hints;
  return (
    <div className="prompt-spell">
      <Illustration src={atlas.img(entry)} word={entry.w} topic={refw.topic} eager className="spell-art" />
      <div>
        <p className="spell-zh">
          <span className="pos">{entry.senses[0].pos}</span> {entry.senses[0].zh}
        </p>
        {sentence && (
          <p className="cloze cloze-sm" lang="en">
            {sentence.before}
            <span className="blank">　　　</span>
            {sentence.after}
          </p>
        )}
        <Speak url={atlas.audio(entry, accent)} text={entry.w} accent={accent} size="sm" label="聽發音" onPlay={onSpeak} />
      </div>
    </div>
  );
}

function SpellInput({ entry, pending, hints, inputRef, onHint, onSubmit }: { entry: Entry; pending?: { correct: boolean; value: string }; hints: number; inputRef?: React.RefObject<HTMLInputElement | null>; onHint: () => void; onSubmit: (v: string) => void }) {
  const [value, setValue] = useState("");
  const fallbackRef = useRef<HTMLInputElement>(null);
  const input = inputRef ?? fallbackRef;
  const target = entry.w;
  const prefix = target.slice(0, hints);
  useEffect(() => {
    if (hints && !normalize(value).startsWith(normalize(prefix))) setValue(prefix);
    input.current?.focus();
  }, [hints]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = pending ? pending.value : value;
  const shownChars = Array.from(shown);
  return (
    <form
      className="spell"
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending && value.trim()) onSubmit(value);
      }}
    >
      <div className="slots" aria-hidden="true" onClick={() => input.current?.focus()}>
        {Array.from(target).map((ch, i) => {
          const typed = shownChars[i];
          const ok = typed !== undefined && typed.toLowerCase() === ch.toLowerCase();
          return (
            <span key={i} className={`slot ${ch === " " ? "slot-space" : ""} ${typed !== undefined ? (pending ? (ok ? "is-ok" : "is-bad") : "is-filled") : ""} ${!pending && i === shownChars.length ? "is-caret" : ""}`}>
              {pending && !pending.correct ? ch : typed ?? ""}
            </span>
          );
        })}
      </div>
      <input
        ref={input}
        className="spell-input"
        value={shown}
        onChange={(e) => !pending && setValue(clampSpellInput(e.target.value, target))}
        autoFocus
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        aria-label={`拼寫，${target.length} 個字元`}
        readOnly={!!pending}
      />
      {!pending && (
        <div className="spell-actions">
          <button type="button" className="btn btn-ghost" onClick={onHint} disabled={hints >= target.length - 1}>
            <Lightbulb size={17} /> 提示字母
          </button>
          <button type="submit" className="btn btn-primary" disabled={!value.trim()}>
            確認 <kbd>Enter</kbd>
          </button>
        </div>
      )}
    </form>
  );
}

function Feedback({ entry, refw, correct, onNext }: { entry: Entry; refw: WordRef; correct: boolean; onNext: () => void }) {
  const atlas = useAtlas();
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => btn.current?.focus({ preventScroll: true }), []);
  return (
    <div className={`feedback ${correct ? "is-right" : "is-wrong"}`} role="status">
      <div className="feedback-inner">
        <Illustration src={atlas.img(entry, "thumb")} word={entry.w} topic={refw.topic} className="feedback-art" />
        <div className="feedback-text">
          <p className="feedback-verdict">{correct ? "答對了" : "沒關係，記住它"}</p>
          <p className="feedback-word">
            <b lang="en">{entry.w}</b>
            <span className="ipa">{entry.uk || entry.us}</span>
          </p>
          <p className="feedback-zh">
            {entry.senses
              .slice(0, 2)
              .map((s) => `${s.pos} ${s.zh}`)
              .join("　")}
          </p>
          {entry.ex[0] && (
            <p className="feedback-ex" lang="en">
              <Highlight text={entry.ex[0].en} word={entry.w} />
            </p>
          )}
        </div>
        <button ref={btn} className={`btn btn-xl ${correct ? "btn-sage" : "btn-terra"}`} onClick={onNext}>
          繼續 <ArrowRight size={20} />
        </button>
      </div>
    </div>
  );
}

function Summary({ session }: { session: ActiveSession }) {
  const atlas = useAtlas();
  useEffect(() => {
    if (store.get().settings.sfx) void cue("complete");
  }, []);
  const stats = sessionStats(session);
  const words = Object.keys(session.graded).map((id) => atlas.byId.get(id)!).filter(Boolean);
  const wrong = words.filter((w) => session.graded[w.id] === Rating.Again);
  const minutes = Math.max(1, Math.round(((session.finished ?? Date.now()) - session.started) / 60000));
  const done = async () => {
    const result = await store.commit((progress) => progress.session?.id === session.id ? { ...progress, session: null } : null, atlas.id);
    if (result === "failed") toast("儲存失敗，請重新嘗試", "warn");
    else go({ page: "today" });
  };
  const again = async () => {
    const result = await startSession(atlas, session, { ids: wrong.map((word) => word.id) });
    if (result === "failed") toast("儲存失敗，請重新嘗試", "warn");
  };
  return (
    <div className="learn summary">
      <div className="summary-card">
        <div className="summary-sky">
          <Galaxy mode="mini" highlight={words.map((w) => w.id)} ignite />
          <p>今天點亮了 {words.length} 顆星</p>
        </div>
        <p className="eyebrow">這一程結束了</p>
        <h1 className="display">{stats.accuracy >= 90 ? "漂亮的一程。" : stats.accuracy >= 60 ? "穩穩向前。" : "錯過的，會再相遇。"}</h1>
        <div className="summary-stats">
          <Ring value={stats.accuracy / 100} size={128} tone={stats.accuracy >= 60 ? "sage" : "terra"}>
            <b>{stats.accuracy}%</b>
            <small>首次正確</small>
          </Ring>
          <dl>
            <div>
              <dt>新詞</dt>
              <dd>{session.newIds.filter((id) => id in session.graded).length}</dd>
            </div>
            <div>
              <dt>複習</dt>
              <dd>{session.reviewIds.filter((id) => id in session.graded).length}</dd>
            </div>
            <div>
              <dt>用時</dt>
              <dd>
                {minutes}
                <small>分鐘</small>
              </dd>
            </div>
          </dl>
        </div>
        <ul className="summary-words">
          {words.map((w) => (
            <li key={w.id} className={session.graded[w.id] === Rating.Again ? "is-wrong" : ""}>
              <Illustration src={atlas.img(w, "thumb")} word={w.word} topic={w.topic} />
              <span lang="en">{w.word}</span>
              <small>{w.zh}</small>
            </li>
          ))}
        </ul>
        <p className="summary-note">FSRS 已為每個詞排好下次相遇的時間。答錯的詞，會更早回來。</p>
        <div className="summary-actions">
          {wrong.length > 0 && (
            <button className="btn btn-ghost" onClick={again}>
              <RotateCcw size={18} /> 再練 {wrong.length} 個錯詞
            </button>
          )}
          <button className="btn btn-ghost" onClick={() => shareSession(atlas, session)}>
            <Share2 size={18} /> 分享成績卡
          </button>
          <button className="btn btn-primary btn-xl" onClick={done} ref={(b) => b?.focus({ preventScroll: true })}>
            完成 <ArrowRight size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Page-level shortcuts that ignore typing in inputs (except Enter, which forms handle). */
export function useKeys(map: Record<string, () => void>) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA";
      if (typing && !(e.key === "Enter" && (t as HTMLInputElement).readOnly)) return;
      if (t.tagName === "BUTTON" && (e.key === "Enter" || e.key === " ")) return;
      const fn = ref.current[e.key];
      if (fn) {
        e.preventDefault();
        fn();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
}
