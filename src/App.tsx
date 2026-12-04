import { BookOpen, ChevronLeft, ChevronRight, ChevronDown, Check, Compass, Github, Keyboard, Moon, Search, Sun, User } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AtlasContext, PracticeGuardContext, useAtlas, useEntry } from "./atlas/context";
import { loadCatalog, loadOpenAtlas, loadPrivateAtlas, type DatasetInfo } from "./atlas/data";
import { IELTS_ID, publicDatasetInfo } from "./atlas/datasets";
import { stopAudio } from "./lib/audio";
import type { Atlas } from "./atlas/types";
import { REPO_URL } from "./config";
import { closeWord, currentLocation, go, goToDataset, initialDataset, onDatasetNavigation, openWord, useLocation, waitForHistory, type Location, type Route } from "./lib/router";
import { AtlasPage } from "./pages/Atlas";
import { About } from "./pages/About";
import { Learn } from "./pages/Learn";
import { Me } from "./pages/Me";
import { Onboarding } from "./pages/Onboarding";
import { Practice } from "./pages/Practice";
import { Today } from "./pages/Today";
import { cue } from "./lib/sound";
import { SELECTION_KEY, store, useStore } from "./store/store";
import { EntryView } from "./ui/EntryView";
import { AmbienceController, AmbiencePicker } from "./ui/Ambience";
import { Logo } from "./ui/Logo";
import { Palette } from "./ui/Palette";
import { Sheet } from "./ui/Sheet";
import { shouldShowSplash, Splash } from "./ui/Splash";
import { Toasts } from "./ui/Toast";

const NAV: { page: Route["page"]; label: string; icon: typeof Compass }[] = [
  { page: "today", label: "今日", icon: Compass },
  { page: "atlas", label: "图鉴", icon: BookOpen },
  { page: "practice", label: "练习", icon: Keyboard },
  { page: "me", label: "我的", icon: User },
];

function useTheme() {
  const theme = useStore((s) => s.settings.theme);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
    const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0D1120" : "#F6F1E7");
  }, [theme]);
  return theme;
}

function selection(scope: "localStorage" | "sessionStorage") {
  try {
    return window[scope].getItem(SELECTION_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

type SwitchRequest = {
  id: string;
  destination: Location;
  apply: () => void;
  restore?: Promise<void>;
  remember?: boolean;
  fallback?: boolean;
};

export default function App() {
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const active = useRef<Atlas | null>(null);
  const [catalog, setCatalog] = useState<DatasetInfo[]>([]);
  const catalogRef = useRef<DatasetInfo[]>([]);
  const [privateAtlas, setPrivateAtlas] = useState<Atlas | null>(null);
  const privateRef = useRef<Atlas | null>(null);
  const [failure, setFailure] = useState<{ message: string; request: SwitchRequest; invalid: boolean }>();
  const [available, setAvailable] = useState<DatasetInfo[]>([]);
  const [pending, setPending] = useState<string>();
  const serial = useRef(0);
  const practicing = useRef(false);
  const readOnly = useStore((s) => s.readOnly);
  useTheme();

  const guardPractice = useCallback((value: boolean) => { practicing.current = value; }, []);

  const requestSwitch = useCallback(async (request: SwitchRequest) => {
    const ticket = ++serial.current;
    const current = () => serial.current === ticket;
    setFailure(undefined);
    setAvailable([]);
    const asked = !!active.current && practicing.current;
    const confirmSwitch = () => confirm("目前這輪練習尚未完成。要切換詞庫嗎？");
    if (asked && !confirmSwitch()) {
      setPending(undefined);
      return;
    }
    setPending(request.id);
    let invalid = false;
    try {
      await request.restore;
      if (!current()) return;
      let datasets = catalogRef.current;
      if (!datasets.length) {
        datasets = request.fallback ? publicDatasetInfo : await loadCatalog();
        if (!current()) return;
        catalogRef.current = datasets;
        setCatalog(datasets);
      }
      const info = datasets.find((item) => item.id === request.id);
      let next = privateRef.current?.id === request.id ? privateRef.current : null;
      if (import.meta.env.DEV && !info && !next && !privateRef.current) {
        const ielts = await loadOpenAtlas(datasets.find((item) => item.id === IELTS_ID)!);
        const dev = await loadPrivateAtlas(ielts);
        if (!current()) return;
        privateRef.current = dev;
        setPrivateAtlas(dev);
        if (request.id === "private" || dev?.id === request.id) next = dev;
      }
      if (!info && !next) {
        invalid = true;
        throw new Error("無效的詞庫連結");
      }
      next ??= await loadOpenAtlas(info!);
      await waitForHistory();
      if (!current()) return;
      if (!asked && active.current && practicing.current && !confirmSwitch()) return;
      const target = next;
      const status = await store.activate(target.id, target.version, current, () => {
        stopAudio();
        active.current = target;
        practicing.current = false;
        setAtlas(target);
        if (request.id === "private") goToDataset({ ...request.destination, dataset: target.id }, true, true);
        else request.apply();
      }, request.remember && target.kind === "open" ? "recent" : "tab");
      if (status === "failed") throw new Error("瀏覽器無法保存詞庫或原詞庫的進度");
      if (status === "saved" && import.meta.env.DEV && target.id === IELTS_ID && !privateRef.current) {
        void loadPrivateAtlas(target).then((value) => {
          if (value) {
            privateRef.current = value;
            setPrivateAtlas(value);
          }
        }, () => undefined);
      }
    } catch (error) {
      if (current()) {
        setFailure({ request, invalid, message: error instanceof Error ? error.message : "詞庫載入失敗" });
        if (!active.current && !invalid) {
          const alternatives = (catalogRef.current.length ? catalogRef.current : publicDatasetInfo).filter((item) => item.id !== request.id);
          void Promise.all(alternatives.map((item) => loadOpenAtlas(item).then(() => item, () => null))).then((results) => {
            if (current()) setAvailable(results.filter((item): item is DatasetInfo => !!item));
          });
        }
      }
    } finally {
      if (current()) setPending(undefined);
    }
  }, []);

  useEffect(() => {
    const start = currentLocation();
    const known = initialDataset();
    const tab = selection("sessionStorage");
    const legacyPrivate = import.meta.env.DEV && store.get().settings.dataset === "private" ? "private" : undefined;
    const id = known ?? tab ?? selection("localStorage") ?? legacyPrivate ?? IELTS_ID;
    const destination = { ...start, dataset: id };
    void requestSwitch({
      id, destination,
      remember: !tab && !!start.dataset,
      apply: () => goToDataset(destination, true, true),
    });
    return () => { serial.current += 1; };
  }, [requestSwitch]);

  useEffect(() => onDatasetNavigation((destination, navigation) => {
    if (destination.dataset) void requestSwitch({
      id: destination.dataset,
      destination,
      apply: navigation.apply,
      restore: navigation.restore,
      remember: true,
    });
  }), [requestSwitch]);

  const choose = (id: string, replace = false, fallback = false) => {
    if (id === active.current?.id) return;
    const destination: Location = { route: { page: "today" }, word: null, dataset: id };
    void requestSwitch({ id, destination, remember: true, fallback, apply: () => goToDataset(destination, replace) });
  };

  const datasets = privateAtlas ? [...catalog, { id: privateAtlas.id, name: privateAtlas.name, index: "" }] : catalog;
  if (!atlas) {
    const recentId = selection("localStorage") ?? IELTS_ID;
    const recent = datasets.find((item) => item.id === recentId) ?? datasets.find((item) => item.id === IELTS_ID);
    return (
      <div className="boot" aria-busy={!!pending}>
        <Logo />
        {failure ? <>
          <p role="alert">{failure.message}</p>
          {failure.invalid && recent ? (
            <button className="btn btn-primary" onClick={() => choose(recent.id, true)}>前往 {recent.name}</button>
          ) : <>
            <button className="btn btn-primary" onClick={() => requestSwitch(failure.request)}>重新嘗試</button>
            {!!available.length && <DatasetPicker datasets={available} choose={(id) => choose(id, true, !catalogRef.current.length)} label="切換至可用詞庫" />}
          </>}
        </> : <span className="spinner" />}
      </div>
    );
  }
  const picker = <DatasetPicker datasets={datasets} current={atlas.id} choose={choose} label={atlas.name} />;
  return (
    <AtlasContext.Provider value={atlas}>
      <PracticeGuardContext.Provider value={guardPractice}>
        <Shell key={atlas.id + ":" + atlas.version} picker={picker} notice={
          <>
            {pending && <p className="dataset-notice" role="status">正在載入詞庫…</p>}
            {failure && <p className="dataset-notice" role="alert">{failure.message} {!failure.invalid && <button className="link" onClick={() => requestSwitch(failure.request)}>重新嘗試</button>}</p>}
            {readOnly && <p className="dataset-notice" role="status">此詞庫已有新版本，目前只能瀏覽。<button className="link" onClick={() => location.reload()}>重新整理</button></p>}
          </>
        } />
      </PracticeGuardContext.Provider>
    </AtlasContext.Provider>
  );
}

function DatasetPicker({ datasets, current, choose, label }: {
  datasets: DatasetInfo[];
  current?: string;
  choose: (id: string) => void;
  label: string;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  return <details className="dataset-picker" ref={details}>
    <summary className="btn btn-ghost" aria-label={'切換詞庫：' + label}>{label}<ChevronDown size={14} /></summary>
    <div className="dataset-menu">
      {datasets.map((item) => (
        <button key={item.id} className="btn btn-ghost" aria-current={current === item.id ? "true" : undefined} onClick={() => {
          if (details.current) details.current.open = false;
          if (current !== item.id) choose(item.id);
        }}>{item.name}{current === item.id && <Check size={15} />}</button>
      ))}
    </div>
  </details>;
}

function Shell({ picker, notice }: { picker: React.ReactNode; notice: React.ReactNode }) {
  const atlas = useAtlas();
  const { route, word } = useLocation();
  const onboarded = useStore((s) => s.settings.onboarded);
  const theme = useStore((s) => s.settings.theme);
  const [palette, setPalette] = useState(false);
  const [splash, setSplash] = useState(shouldShowSplash);
  const focus = route.page === "learn";

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA";
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (e.key === "/" && !typing && !focus) {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [focus]);

  useEffect(() => {
    if (!word) window.scrollTo({ top: 0 });
  }, [route.page]); // eslint-disable-line react-hooks/exhaustive-deps

  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);

  return (
    <div className={`app ${focus ? "is-focus" : ""}`}>
      {!focus && (
        <header className="topbar">
          <a className="topbar-logo" href="#/" aria-label="词光 Word Atlas 首页">
            <Logo />
          </a>
          <nav className="topnav" aria-label="主导航">
            {NAV.map(({ page, label }) => (
              <a key={page} href={page === "today" ? "#/" : `#/${page}`} className={route.page === page ? "is-on" : ""} aria-current={route.page === page ? "page" : undefined}>
                {label}
              </a>
            ))}
          </nav>
          <div className="topbar-tools">
            {picker}
            <button className="search-pill" onClick={() => setPalette(true)} aria-label="搜索单词">
              <Search size={17} />
              <span>搜索单词</span>
              <kbd>⌘K</kbd>
            </button>
            <AmbiencePicker />
            <button className="icon-btn" onClick={() => store.settings({ theme: dark ? "light" : "dark" })} aria-label={dark ? "切换到浅色" : "切换到深色"}>
              {dark ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <a className="icon-btn hide-sm" href="#/about" aria-label="关于与开源" title="关于与开源">
              <Github size={19} />
            </a>
          </div>
        </header>
      )}

      {focus && <div className="dataset-focus">{picker}</div>}
      {notice}
      <main className="main" id="main">
        {route.page === "today" && <Today />}
        {route.page === "atlas" && <AtlasPage route={route} />}
        {route.page === "learn" && <Learn />}
        {route.page === "practice" && <Practice />}
        {route.page === "me" && <Me />}
        {route.page === "about" && <About />}
      </main>

      {!focus && (
        <footer className="footer">
          <Logo compact />
          <p>
            免费开源 ·{" "}
            <a href={REPO_URL} target="_blank" rel="noreferrer">
              GitHub
            </a>{" "}
            · <a href="#/about">关于</a>
          </p>
        </footer>
      )}

      {!focus && (
        <nav className="tabbar" aria-label="主导航">
          {NAV.map(({ page, label, icon: Icon }) => (
            <a key={page} href={page === "today" ? "#/" : `#/${page}`} className={route.page === page ? "is-on" : ""} aria-current={route.page === page ? "page" : undefined}>
              <Icon size={22} strokeWidth={route.page === page ? 2.1 : 1.7} />
              <span>{label}</span>
            </a>
          ))}
        </nav>
      )}

      <WordSheet id={word} />
      <Palette open={palette} onClose={() => setPalette(false)} />
      {!onboarded && route.page !== "about" && !splash && <Onboarding />}
      {splash && <Splash onDone={() => setSplash(false)} ielts={atlas.id === IELTS_ID} />}
      <Toasts />
      <AmbienceController />
    </div>
  );
}

function WordSheet({ id }: { id: string | null }) {
  const atlas = useAtlas();
  const opened = id !== null;
  useEffect(() => {
    if (opened && store.get().settings.sfx) void cue("page");
  }, [opened]);
  const { entry, error, retry } = useEntry(id);
  const ref = id ? atlas.byId.get(id) : undefined;
  const neighbor = useCallback(
    (d: number) => {
      if (!ref) return;
      const n = atlas.words[ref.order + d];
      if (n) go(currentLocation().route, n.id, true);
    },
    [atlas, ref],
  );
  useEffect(() => {
    if (!id) return;
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "ArrowLeft") neighbor(-1);
      if (e.key === "ArrowRight") neighbor(1);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [id, neighbor]);
  return (
    <Sheet open={!!id} onClose={closeWord} label={ref ? `${ref.word} 词条` : "词条"} wide>
      {entry ? (
        <EntryView key={entry.id} entry={entry} />
      ) : id && !ref ? (
        <div className="sheet-error"><p>找不到詞條</p><button className="btn btn-ghost" onClick={() => go({ page: "atlas" })}>返回圖鑑</button></div>
      ) : error ? (
        <div className="sheet-error"><p>{error}</p><button className="btn btn-ghost" onClick={retry}>重新嘗試</button></div>
      ) : (
        <span className="spinner" />
      )}
      {ref && (
        <nav className="sheet-nav" aria-label="切换词条">
          <button className="icon-btn" onClick={() => neighbor(-1)} disabled={ref.order === 0} aria-label="上一个">
            <ChevronLeft size={20} />
          </button>
          <span>
            {(ref.order + 1).toLocaleString()} / {atlas.count.toLocaleString()}
          </span>
          <button className="icon-btn" onClick={() => neighbor(1)} disabled={ref.order >= atlas.count - 1} aria-label="下一个">
            <ChevronRight size={20} />
          </button>
        </nav>
      )}
    </Sheet>
  );
}

export { openWord };
