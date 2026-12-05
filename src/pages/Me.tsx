import { Download, RotateCcw, Upload } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { datasetNames } from "../atlas/datasets";
import { useAtlas } from "../atlas/context";
import { isMastered } from "../store/srs";
import { dayKey, exportBackup, hasRecords, previewBackup, resetProgress, restoreBackup, store, useStore, type BackupPlan, type Settings } from "../store/store";
import { Sheet } from "../ui/Sheet";
import { toast } from "../ui/Toast";
import { streakOf } from "./Today";

export function Me() {
  const atlas = useAtlas();
  const progress = useStore((s) => s.progress);
  const settings = useStore((s) => s.settings);
  const saveError = useStore((s) => s.saveError);
  const file = useRef<HTMLInputElement>(null);
  const readOnly = useStore((s) => s.readOnly);
  const [plan, setPlan] = useState<BackupPlan>();
  const [issue, setIssue] = useState<{ message: string; unsupported?: string[] }>();
  const [restoring, setRestoring] = useState(false);

  const stats = useMemo(() => {
    const cards = Object.entries(progress.cards).filter(([id]) => atlas.byId.has(id)).map(([, card]) => card);
    const days = Object.values(progress.days);
    const r = days.reduce((n, d) => n + d.r, 0);
    const c = days.reduce((n, d) => n + d.c, 0);
    const t = days.reduce((n, d) => n + d.t, 0);
    const forecast = Array.from({ length: 7 }, (_, i) => {
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      end.setDate(end.getDate() + i);
      const start = new Date(end);
      start.setHours(0, 0, 0, 0);
      return cards.filter((x) => (i === 0 ? x.due <= end.getTime() : x.due >= start.getTime() && x.due <= end.getTime())).length;
    });
    return { learned: cards.length, mastered: cards.filter(isMastered).length, reviews: r, accuracy: r ? Math.round((c / r) * 100) : 0, minutes: Math.round(t / 60), forecast };
  }, [atlas, progress]);

  const set = (patch: Partial<Settings>) => store.settings(patch);
  const download = async () => {
    const backup = await exportBackup().catch(() => null);
    if (backup === null) return toast("無法讀取本機備份，請重新嘗試。", "warn");
    const blob = new Blob([backup], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `word-atlas-backup-${dayKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const restore = async (f: File) => {
    if (f.size > 30 * 1024 * 1024) return toast("文件太大，不像是學習備份。", "warn");
    const preview = previewBackup(await f.text());
    setIssue(preview.ok ? undefined : { message: preview.error, unsupported: preview.unsupported });
    setPlan(preview.ok ? preview.plan : undefined);
  };
  const confirmRestore = async () => {
    if (!plan || restoring) return;
    setRestoring(true);
    const result = await restoreBackup(plan);
    setRestoring(false);
    if (result.ok) {
      setPlan(undefined);
      setIssue(undefined);
      toast(`已還原 ${result.cards} 個詞的學習進度`);
    } else setIssue({ message: result.error });
  };
  const maxF = Math.max(1, ...stats.forecast);

  return (
    <div className="page me">
      <header className="page-head">
        <p className="eyebrow">我的</p>
        <h1 className="display">你的星空</h1>
      </header>

      <section className="stat-strip">
        <div>
          <dt>連續學習</dt>
          <dd>
            {streakOf(progress.days)}
            <small>天</small>
          </dd>
        </div>
        <div>
          <dt>已點亮</dt>
          <dd>{stats.learned.toLocaleString()}</dd>
        </div>
        <div>
          <dt>長期記住</dt>
          <dd>{stats.mastered.toLocaleString()}</dd>
        </div>
        <div>
          <dt>首次正確率</dt>
          <dd>
            {stats.accuracy}
            <small>%</small>
          </dd>
        </div>
        <div>
          <dt>學習時長</dt>
          <dd>
            {stats.minutes}
            <small>分鐘</small>
          </dd>
        </div>
      </section>

      <div className="me-grid">
        <section className="panel">
          <h3 className="eyebrow">過去 20 周</h3>
          <Heatmap days={progress.days} />
          <p className="muted">一格是一天，顏色越深，那天答得越多。「長期記住」指記憶穩定度超過 21 天。</p>
        </section>

        <section className="panel">
          <h3 className="eyebrow">未來 7 天的複習量</h3>
          <ol className="forecast">
            {stats.forecast.map((n, i) => (
              <li key={i}>
                <span style={{ height: `${(n / maxF) * 100}%` }} />
                <b>{n}</b>
                <small>{i === 0 ? "今天" : i === 1 ? "明天" : `+${i}`}</small>
              </li>
            ))}
          </ol>
        </section>

        <section className="panel settings">
          <h3 className="eyebrow">學習設置</h3>
          <Field label="每日新詞" hint="複習不設上限，演算法只安排快要遺忘的詞。">
            <div className="segmented">
              {[5, 10, 15, 20, 30].map((n) => (
                <button key={n} className={settings.dailyNew === n ? "is-on" : ""} onClick={() => set({ dailyNew: n })}>
                  {n}
                </button>
              ))}
            </div>
          </Field>
          <Field label="從哪個難度開始" hint={atlas.words.some((word) => word.cefr >= 0) ? "優先安排這個程度以上的新詞。" : "此詞庫目前未分級，練習可使用全部詞條。"}>
            <div className="segmented">
              {atlas.cefr.map((l, i) => (
                <button key={l} className={settings.startLevel === i ? "is-on" : ""} onClick={() => set({ startLevel: i })}>
                  {l}
                </button>
              ))}
            </div>
          </Field>
          <Field label="目標記憶率" hint="越高複習越頻繁。90% 是大多數人的甜點。">
            <div className="segmented">
              {[0.85, 0.9, 0.95].map((n) => (
                <button key={n} className={settings.retention === n ? "is-on" : ""} onClick={() => set({ retention: n })}>
                  {Math.round(n * 100)}%
                </button>
              ))}
            </div>
          </Field>
          <Field label="發音">
            <div className="segmented">
              <button className={settings.accent === "uk" ? "is-on" : ""} onClick={() => set({ accent: "uk" })}>
                英式
              </button>
              <button className={settings.accent === "us" ? "is-on" : ""} onClick={() => set({ accent: "us" })}>
                美式
              </button>
            </div>
          </Field>
          <Field label="外觀">
            <div className="segmented">
              {(
                [
                  ["system", "跟隨系統"],
                  ["light", "淺色"],
                  ["dark", "深色"],
                ] as const
              ).map(([k, l]) => (
                <button key={k} className={settings.theme === k ? "is-on" : ""} onClick={() => set({ theme: k })}>
                  {l}
                </button>
              ))}
            </div>
          </Field>
          <Toggle label="自動播放發音" on={settings.autoplay} set={(v) => set({ autoplay: v })} />
          <Toggle label="介面音效" on={settings.sfx} set={(v) => set({ sfx: v })} />
          <Toggle label="開屏動畫（每天一次）" on={settings.splash} set={(v) => set({ splash: v })} />
          <Toggle label="複習時加入拼寫題" on={settings.spell} set={(v) => set({ spell: v })} />
        </section>

        <section className="panel">
          <h3 className="eyebrow">資料</h3>
          <p className="muted">進度只存在這台裝置的瀏覽器裡：沒有帳號，沒有伺服器。換裝置時，匯出備份再匯入即可。</p>
          {saveError && <p className="warn-text">瀏覽器拒絕儲存（可能是隱私模式或空間已滿）。請盡快匯出備份。</p>}
          <div className="data-actions">
            <button className="btn btn-ghost" onClick={download}>
              <Download size={18} /> 匯出備份
            </button>
            <button className="btn btn-ghost" onClick={() => file.current?.click()}>
              <Upload size={18} /> 匯入備份
            </button>
            <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && restore(e.target.files[0]).finally(() => (e.target.value = ""))} />
            <button
              className="btn btn-ghost btn-danger"
              disabled={readOnly}
              onClick={async () => {
                if (confirm("確定清空這個詞庫的全部學習記錄？此操作無法撤銷，建議先匯出備份。")) {
                  const result = await resetProgress();
                  if (result === "saved") toast("學習記錄已清空");
                  if (result === "failed") toast("清除失敗，請重新嘗試", "warn");
                }
              }}
            >
              <RotateCcw size={18} /> 清空記錄
            </button>
          </div>
        </section>
      </div>
      <Sheet open={!!plan || !!issue} onClose={() => { if (!restoring) { setPlan(undefined); setIssue(undefined); } }} label="還原備份">
        <section className="panel">
          <h2>還原備份</h2>
          {issue && <p role="alert">
            {issue.message}{issue.unsupported && <>｛{issue.unsupported.join("、")}｝<button className="link" onClick={() => location.reload()}>更新 App</button></>}
          </p>}
          {plan && <>
            <h3>詞庫進度</h3>
            <ul>{Object.entries(datasetNames).map(([id, name]) => {
              const progress = plan.datasets[id];
              return <li key={id}>{name} · {progress && hasRecords(progress) ? "覆寫進度並清除未完成場次" : "略過進度"}</li>;
            })}</ul>
            {plan.shared && <>
              <h3>將套用的設定</h3>
              <ul>
                <li>全域預設程度 · {atlas.cefr[plan.defaultLevel ?? 0]}</li>
                {Object.entries(plan.levels).map(([id, level]) => <li key={id}>{datasetNames[id]}起始程度 · {atlas.cefr[level]}</li>)}
                <li>每日新詞 · {plan.shared.dailyNew}</li>
                <li>記憶保留率 · {Math.round(plan.shared.retention * 100)}%</li>
                <li>發音 · {plan.shared.accent === "uk" ? "英式" : "美式"}</li>
                <li>主題 · {({ light: "淺色", dark: "深色", system: "系統" })[plan.shared.theme]}</li>
                <li>環境音 · {({ off: "關閉", stars: "星空", rain: "雨", sea: "海", forest: "森林", fire: "火焰", voyage: "航行", cafe: "咖啡館" })[plan.shared.ambience]}，音量 {Math.round(plan.shared.ambienceVolume * 100)}%</li>
                <li>{Object.entries({
                  自動播放: plan.shared.autoplay, 拼字題: plan.shared.spell, 音效: plan.shared.sfx,
                  開場動畫: plan.shared.splash, 已完成新手引導: plan.shared.onboarded,
                }).map(([label, enabled]) => label + " " + (enabled ? "是" : "否")).join(" · ")}</li>
              </ul>
            </>}
            <button className="btn btn-primary" disabled={restoring} onClick={confirmRestore}>
              {restoring ? "還原中…" : issue ? "重新嘗試" : "確認還原"}
            </button>
          </>}
        </section>
      </Sheet>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <div>
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </div>
      {children}
    </div>
  );
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="field toggle">
      <b>{label}</b>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} />
      <span className="switch" aria-hidden="true" />
    </label>
  );
}

function Heatmap({ days }: { days: Record<string, { r: number }> }) {
  const weeks = 20;
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - (weeks * 7 - 1) - end.getDay());
  const cells: { k: string; v: number; future: boolean }[] = [];
  const d = new Date(start);
  for (let i = 0; i < (weeks + 1) * 7; i++) {
    const k = dayKey(d);
    cells.push({ k, v: days[k]?.r ?? 0, future: d > end });
    d.setDate(d.getDate() + 1);
  }
  const lvl = (v: number) => (v === 0 ? 0 : v < 10 ? 1 : v < 25 ? 2 : v < 50 ? 3 : 4);
  return (
    <div className="heatmap" role="img" aria-label="學習熱力圖">
      {cells.map((c) => (
        <span key={c.k} className={`h${c.future ? "x" : lvl(c.v)}`} title={`${c.k} · ${c.v} 題`} />
      ))}
    </div>
  );
}
