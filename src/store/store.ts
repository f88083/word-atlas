import { useSyncExternalStore } from "react";
import type { Accent } from "../atlas/types";
import { IELTS_ID, PUBLIC_DATASETS } from "../atlas/datasets";
import type { CardState, Grade } from "./srs";

export type QuizKind = "meaning" | "picture" | "listen" | "spell" | "recall";
export type Step = { id: string; kind: "intro" } | { id: string; kind: QuizKind; retry?: boolean; options?: string[] };

export interface ActiveSession {
  id: string;
  started: number;
  steps: Step[];
  index: number;
  /** First-attempt grade per word; retries never change it. */
  graded: Record<string, Grade>;
  newIds: string[];
  reviewIds: string[];
  /** Answer shown but not yet continued; survives reload without double counting. */
  pending?: { correct: boolean; value: string; day?: string; options?: { id: string; label: string }[] };
  introTime?: Record<string, number>;
  contentVersion?: number;
  finished?: number;
}

export interface DayStat {
  n: number; // new words met
  r: number; // graded reviews (first attempts)
  c: number; // correct first attempts
  t: number; // active seconds
}

export interface TypingRound {
  at: number;
  mode: "word" | "sentence" | "dictation";
  items: number;
  wpm: number;
  accuracy: number;
}

export interface Progress {
  version: 2;
  datasetId: string;
  resetSequence: number;
  cards: Record<string, CardState>;
  bookmarks: string[];
  days: Record<string, DayStat>;
  typing: TypingRound[];
  session: ActiveSession | null;
  /** Rolling list of recent mistakes, newest first. */
  mistakes: string[];
}

export interface Settings {
  accent: Accent;
  autoplay: boolean;
  dailyNew: number;
  retention: number;
  theme: "system" | "light" | "dark";
  sfx: boolean;
  spell: boolean;
  startLevel: number;
  onboarded: boolean;
  dataset: "open" | "private";
  ambience: "off" | "stars" | "rain" | "sea" | "forest" | "fire" | "voyage" | "cafe";
  ambienceVolume: number;
  splash: boolean;
}

export const defaultSettings: Settings = {
  accent: "uk",
  autoplay: true,
  dailyNew: 10,
  retention: 0.9,
  theme: "dark",
  sfx: true,
  spell: true,
  startLevel: 0,
  onboarded: false,
  dataset: "open",
  ambience: "stars",
  ambienceVolume: 0.45,
  splash: true,
};

export const emptyProgress = (datasetId: string): Progress => ({
  version: 2,
  datasetId,
  resetSequence: 0,
  cards: {},
  bookmarks: [],
  days: {},
  typing: [],
  session: null,
  mistakes: [],
});

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const SETTINGS_KEY = "word-atlas:settings";
export const SELECTION_KEY = "word-atlas:selected-dataset";
export const progressKey = (id: string) => `word-atlas:v2:${id}`;
const versionKey = (id: string) => `word-atlas:content:${id}`;

export function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
export function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

type StorageWrite = [storage: Storage, key: string, value: string];

function writeTogether(changes: StorageWrite[]) {
  const applied: [Storage, string, string | null][] = [];
  try {
    for (const [storage, key, value] of changes) {
      const before = storage.getItem(key);
      storage.setItem(key, value);
      applied.push([storage, key, before]);
    }
    return { ok: true } as const;
  } catch (error) {
    let rollbackFailed = false;
    for (const [storage, key, original] of applied.reverse()) {
      try {
        if (original === null) storage.removeItem(key);
        else storage.setItem(key, original);
      } catch { rollbackFailed = true; }
    }
    return { ok: false, error, rollbackFailed } as const;
  }
}

/* ---------- validation (backups and stored data are untrusted) ---------- */

export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown, lo = -Infinity, hi = Infinity) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

function validCard(v: unknown): v is CardState {
  return (
    isObj(v) &&
    num(v.due, 0) &&
    num(v.s, 0) &&
    num(v.d, 0, 11) &&
    num(v.el, 0) &&
    num(v.sd, 0) &&
    num(v.ls, 0) &&
    num(v.reps, 0) &&
    num(v.lapses, 0) &&
    [0, 1, 2, 3].includes(v.st as number) &&
    (v.last === undefined || num(v.last, 0)) &&
    num(v.seen, 0)
  );
}

export function sanitizeProgress(v: unknown, datasetId: string): Progress {
  const out = emptyProgress(datasetId);
  if (!isObj(v) || v.version !== 2) return out;
  if (num(v.resetSequence, 0, Number.MAX_SAFE_INTEGER) && Number.isSafeInteger(v.resetSequence))
    out.resetSequence = v.resetSequence as number;
  if (isObj(v.cards)) for (const [k, c] of Object.entries(v.cards)) if (validCard(c)) out.cards[k] = c;
  if (Array.isArray(v.bookmarks)) out.bookmarks = v.bookmarks.filter((x): x is string => typeof x === "string").slice(0, 20000);
  if (Array.isArray(v.mistakes)) out.mistakes = v.mistakes.filter((x): x is string => typeof x === "string").slice(0, 300);
  if (isObj(v.days))
    for (const [k, d] of Object.entries(v.days))
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && isObj(d) && num(d.n, 0) && num(d.r, 0) && num(d.c, 0) && num(d.t, 0))
        out.days[k] = { n: d.n as number, r: d.r as number, c: d.c as number, t: d.t as number };
  if (Array.isArray(v.typing))
    out.typing = v.typing
      .filter(
        (t): t is TypingRound =>
          isObj(t) && num(t.at, 0) && ["word", "sentence", "dictation"].includes(t.mode as string) && num(t.items, 0) && num(t.wpm, 0, 400) && num(t.accuracy, 0, 100),
      )
      .slice(-500);
  const s = v.session;
  if (isObj(s) && typeof s.id === "string" && num(s.started, 0) && Array.isArray(s.steps) && num(s.index, 0) && isObj(s.graded) && Array.isArray(s.newIds) && Array.isArray(s.reviewIds))
    out.session = s as unknown as ActiveSession;
  return out;
}

export function sanitizeSettings(v: unknown): Settings {
  const s = { ...defaultSettings };
  if (!isObj(v)) return s;
  if (v.accent === "uk" || v.accent === "us") s.accent = v.accent;
  if (typeof v.autoplay === "boolean") s.autoplay = v.autoplay;
  if (num(v.dailyNew, 0, 100)) s.dailyNew = Math.round(v.dailyNew as number);
  if (num(v.retention, 0.7, 0.97)) s.retention = v.retention as number;
  if (v.theme === "system" || v.theme === "light" || v.theme === "dark") s.theme = v.theme;
  if (typeof v.sfx === "boolean") s.sfx = v.sfx;
  if (typeof v.spell === "boolean") s.spell = v.spell;
  if (num(v.startLevel, 0, 5)) s.startLevel = Math.round(v.startLevel as number);
  if (typeof v.onboarded === "boolean") s.onboarded = v.onboarded;
  if (v.dataset === "open" || v.dataset === "private") s.dataset = v.dataset;
  if (["off", "stars", "rain", "sea", "forest", "fire", "voyage", "cafe"].includes(v.ambience as string)) s.ambience = v.ambience as Settings["ambience"];
  if (num(v.ambienceVolume, 0, 1)) s.ambienceVolume = v.ambienceVolume as number;
  if (typeof v.splash === "boolean") s.splash = v.splash;
  return s;
}

/* ---------- store ---------- */

export type StoredSettings = Omit<Settings, "startLevel"> & { startLevel: number; levels: Record<string, number> };

export function readSettings(): StoredSettings {
  const raw = read<Record<string, unknown>>(SETTINGS_KEY);
  const shared = sanitizeSettings(raw);
  const levels: Record<string, number> = Object.create(null);
  if (isObj(raw?.levels)) {
    for (const [id, level] of Object.entries(raw.levels))
      if (/^[a-z0-9-]+$/.test(id) && num(level, 0, 5)) levels[id] = Math.round(level as number);
  } else if (raw && num(raw.startLevel, 0, 5)) {
    levels[IELTS_ID] = shared.startLevel;
  }
  return { ...shared, levels };
}

export function loadProgress(id: string) {
  return sanitizeProgress(read(progressKey(id)), id);
}

let storageQueue: Promise<IDBDatabase> | undefined;

function openStorageQueue() {
  storageQueue ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("word-atlas-storage", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("writes");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    storageQueue = undefined;
    throw error;
  });
  return storageQueue;
}

async function serialized<T>(operation: () => T): Promise<T> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (locks) return locks.request("word-atlas:storage", operation);
  if (typeof indexedDB === "undefined") {
    if (typeof document === "undefined") return operation();
    throw new Error("瀏覽器的共用儲存功能無法使用");
  }
  const database = await openStorageQueue();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction("writes", "readwrite");
    let result: T;
    transaction.objectStore("writes").get("lock").onsuccess = () => {
      try { result = operation(); }
      catch (error) {
        transaction.abort();
        reject(error);
      }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(transaction.error);
  });
}

interface State {
  progress: Progress;
  settings: Settings;
  saveError: boolean;
  readOnly: boolean;
}

function activeSettings(id: string): Settings {
  const { levels, ...shared } = readSettings();
  return { ...shared, startLevel: levels[id] ?? shared.startLevel };
}

let state: State = {
  progress: emptyProgress(IELTS_ID),
  settings: activeSettings(IELTS_ID),
  saveError: false,
  readOnly: false,
};
const listeners = new Set<() => void>();
let loadedVersion = 0;
const retryWrites = new Map<string, { resetSequence: number; retry: () => CommitResult }>();

function clearRetryWrites(datasetId: string, keepSequence?: number) {
  const before = retryWrites.size;
  for (const [key, pending] of retryWrites)
    if (key.startsWith(datasetId + ":") && pending.resetSequence !== keepSequence) retryWrites.delete(key);
  return retryWrites.size !== before;
}

function emit() {
  listeners.forEach((listener) => listener());
}

const highestVersion = (id: string) => read<number>(versionKey(id)) ?? 0;

export function refreshStore() {
  const id = state.progress.datasetId;
  const progress = loadProgress(id);
  const discarded = clearRetryWrites(id, progress.resetSequence);
  state = {
    ...state,
    progress,
    settings: activeSettings(id),
    readOnly: !!loadedVersion && loadedVersion < highestVersion(id),
    saveError: discarded ? retryWrites.size > 0 : state.saveError,
  };
  emit();
}

function saveStatus(saveError: boolean) {
  if (state.saveError !== saveError) {
    state = { ...state, saveError };
    emit();
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    const id = state.progress.datasetId;
    if (event.key === versionKey(id) || event.key === progressKey(id) || event.key === SETTINGS_KEY || event.key === null)
      void serialized(refreshStore).catch(() => saveStatus(true));
  });
}

export type CommitResult = "saved" | "conflict" | "failed" | "outdated";

export const store = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  activate(datasetId: string, version: number, current: () => boolean, activate: () => void, remember?: "tab" | "recent") {
    return serialized(() => {
      if (!current()) return "conflict";
      for (const { retry } of retryWrites.values()) {
        if (retry() === "failed") return "failed";
      }
      const changes: StorageWrite[] = [];
      try {
        if (version > highestVersion(datasetId)) changes.push([localStorage, versionKey(datasetId), String(version)]);
        const settings = readSettings();
        if (settings.onboarded && !Object.hasOwn(settings.levels, datasetId)) {
          settings.levels[datasetId] = settings.startLevel;
          changes.push([localStorage, SETTINGS_KEY, JSON.stringify(settings)]);
        }
        if (remember) changes.push([sessionStorage, SELECTION_KEY, datasetId]);
        if (remember === "recent") changes.push([localStorage, SELECTION_KEY, datasetId]);
      } catch {
        return "failed";
      }
      if (!writeTogether(changes).ok) return "failed";
      loadedVersion = version;
      state = {
        progress: loadProgress(datasetId),
        settings: activeSettings(datasetId),
        readOnly: version < highestVersion(datasetId),
        saveError: false,
      };
      activate();
      emit();
      return "saved";
    });
  },
  commit(fn: (progress: Progress) => Progress | null, datasetId = state.progress.datasetId, operation?: string,
    resetSequence = state.progress.resetSequence): Promise<CommitResult> {
    if (state.progress.datasetId !== datasetId) return Promise.resolve("conflict");
    const version = loadedVersion;
    const key = operation ? `${datasetId}:${operation}` : undefined;
    const clear = () => { if (key) retryWrites.delete(key); };
    const commit = (): CommitResult => {
      const previous = loadProgress(datasetId);
      if (previous.resetSequence !== resetSequence) {
        if (state.progress.datasetId === datasetId) refreshStore();
        else if (clearRetryWrites(datasetId, previous.resetSequence)) saveStatus(retryWrites.size > 0);
        return "conflict";
      }
      if (version && version < highestVersion(datasetId)) {
        clear();
        if (state.progress.datasetId === datasetId) refreshStore();
        return "outdated";
      }
      const next = fn(previous);
      if (!next) {
        clear();
        if (state.progress.datasetId === datasetId) refreshStore();
        return "conflict";
      }
      if (next !== previous && !write(progressKey(datasetId), next)) {
        if (key) retryWrites.set(key, pending);
        saveStatus(true);
        return "failed";
      }
      clear();
      if (state.progress.datasetId === datasetId) {
        state = { ...state, progress: next, saveError: retryWrites.size > 0 };
        emit();
      }
      return "saved";
    };
    const pending = { resetSequence, retry: commit };
    return serialized(commit).catch(() => {
      if (key) retryWrites.set(key, pending);
      saveStatus(true);
      return "failed";
    });
  },
  settings(patch: Partial<Settings>) {
    const id = state.progress.datasetId;
    return serialized(() => {
      const settings = readSettings();
      const { startLevel, ...shared } = patch;
      if (startLevel !== undefined) {
        if (patch.onboarded && !settings.onboarded) settings.startLevel = startLevel;
        settings.levels[id] = startLevel;
      }
      const ok = write(SETTINGS_KEY, { ...settings, ...shared });
      if (ok) {
        state = { ...state, settings: activeSettings(state.progress.datasetId), saveError: false };
        emit();
      } else saveStatus(true);
      return ok;
    }).catch(() => {
      saveStatus(true);
      return false;
    });
  },
};

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(state), () => select(state));
}

export function bumpDay(p: Progress, patch: Partial<DayStat>, k = dayKey()): Progress {
  const d = p.days[k] ?? { n: 0, r: 0, c: 0, t: 0 };
  return {
    ...p,
    days: {
      ...p.days,
      [k]: { n: d.n + (patch.n ?? 0), r: d.r + (patch.r ?? 0), c: d.c + (patch.c ?? 0), t: d.t + (patch.t ?? 0) },
    },
  };
}

export function setBookmark(id: string, saved: boolean, resetSequence = state.progress.resetSequence) {
  const datasetId = state.progress.datasetId;
  return store.commit((progress) => {
    if (progress.bookmarks.includes(id) === saved) return progress;
    return { ...progress, bookmarks: saved ? [id, ...progress.bookmarks] : progress.bookmarks.filter((word) => word !== id) };
  }, datasetId, `bookmark:${id}`, resetSequence);
}

export function saveTypingRound(datasetId: string, roundId: number, round: Omit<TypingRound, "at">,
  resetSequence = state.progress.resetSequence) {
  return store.commit((progress) => ({
    ...progress,
    typing: [...progress.typing, { at: Date.now(), ...round }].slice(-500),
  }), datasetId, `typing:${roundId}`, resetSequence);
}

/* ---------- backup ---------- */

type BackupResult = { ok: true; cards: number } | { ok: false; error: string; unsupported?: string[] };
type BackupPreview = { ok: true; plan: BackupPlan } | Extract<BackupResult, { ok: false }>;

export interface BackupPlan {
  datasets: Record<string, Progress>;
  shared?: Omit<Settings, "dataset" | "startLevel">;
  defaultLevel?: number;
  levels: Record<string, number>;
}

export function hasRecords(progress: Progress) {
  return !!(Object.keys(progress.cards).length || Object.keys(progress.days).length ||
    progress.bookmarks.length || progress.mistakes.length || progress.typing.length);
}

function backupProgress(value: unknown, id: string) {
  if (!isObj(value) || value.version !== 2 || value.datasetId !== id ||
      !isObj(value.cards) || !isObj(value.days) ||
      !Array.isArray(value.bookmarks) || !Array.isArray(value.mistakes) || !Array.isArray(value.typing)) return null;
  const wordId = (word: unknown) => typeof word === "string" && /^[a-z0-9-]{1,64}$/.test(word);
  if (!Object.keys(value.cards).every(wordId) || !value.bookmarks.every(wordId) || !value.mistakes.every(wordId)) return null;
  const clean = sanitizeProgress({ ...value, session: null }, id);
  return Object.keys(clean.cards).length === Object.keys(value.cards).length &&
    Object.keys(clean.days).length === Object.keys(value.days).length &&
    clean.bookmarks.length === value.bookmarks.length && clean.mistakes.length === value.mistakes.length &&
    clean.typing.length === value.typing.length ? clean : null;
}

function sharedSettings(settings: Settings) {
  const { dataset: _dataset, startLevel: _startLevel, ...shared } = settings;
  return shared;
}

export function exportBackup(catalog: readonly string[] = PUBLIC_DATASETS) {
  return serialized(() => {
    const settings = readSettings();
    const datasets = Object.fromEntries(catalog.map((id) => [id, {
      progress: { ...loadProgress(id), session: null, resetSequence: undefined },
      startLevel: settings.levels[id] ?? settings.startLevel,
    }]));
    return JSON.stringify({
      app: "word-atlas", version: 3, exported: new Date().toISOString(),
      datasets, settings: sharedSettings(sanitizeSettings(settings)), defaultLevel: settings.startLevel,
    }, null, 1);
  });
}

const validLevel = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 5;

export function previewBackup(text: string): BackupPreview {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "檔案不是有效的 JSON。" };
  }
  if (!isObj(data) || data.app !== "word-atlas") return { ok: false, error: "這不是詞光的學習備份。" };
  const known = new Set<string>(PUBLIC_DATASETS);
  const unsupported = (ids: string[]): BackupPreview => ({ ok: false, error: "備份含有不支援的詞庫", unsupported: ids });
  if (data.version === 2 && isObj(data.progress)) {
    const id = data.progress.datasetId === "open" ? IELTS_ID : data.progress.datasetId;
    if (typeof id !== "string") return { ok: false, error: "舊版備份缺少詞庫識別。" };
    if (!known.has(id)) return unsupported([id]);
    const progress = backupProgress({ ...data.progress, datasetId: id }, id);
    if (!progress) return { ok: false, error: "舊版備份的進度格式或版本無效。" };
    if (data.settings !== undefined && !isObj(data.settings)) return { ok: false, error: "舊版備份的設定格式無效。" };
    return { ok: true, plan: { datasets: { [id]: progress }, levels: {} } };
  }
  if (data.version !== 3 || !isObj(data.datasets)) return { ok: false, error: "備份版本不受支援。" };
  const unknown = Object.keys(data.datasets).filter((id) => !known.has(id));
  if (unknown.length) return unsupported(unknown);
  const settings = data.settings;
  const shared = sharedSettings(sanitizeSettings(settings));
  if (!isObj(settings) || !validLevel(data.defaultLevel) ||
      Object.entries(shared).some(([key, value]) => settings[key] !== value))
    return { ok: false, error: "備份的共用設定或全域程度無效。" };
  const plan: BackupPlan = { datasets: {}, shared, defaultLevel: data.defaultLevel, levels: {} };
  for (const [id, dataset] of Object.entries(data.datasets)) {
    if (!isObj(dataset) || !validLevel(dataset.startLevel))
      return { ok: false, error: `${id} 的起始程度無效。` };
    const progress = backupProgress(dataset.progress, id);
    if (!progress) return { ok: false, error: `${id} 的進度格式或版本無效。` };
    plan.datasets[id] = progress;
    plan.levels[id] = dataset.startLevel;
  }
  return { ok: true, plan };
}

export function restoreBackup(plan: BackupPlan): Promise<BackupResult> {
  return serialized<BackupResult>(() => {
    const records = Object.entries(plan.datasets).filter(([, progress]) => hasRecords(progress));
    if (loadedVersion < highestVersion(state.progress.datasetId) && records.some(([id]) => id === state.progress.datasetId))
      return { ok: false, error: "目前詞庫已有較新版本，請重新整理後再還原。" };
    const settings = readSettings();
    const settingsPatch = plan.shared ? {
      ...settings, ...plan.shared, startLevel: plan.defaultLevel ?? settings.startLevel,
      levels: { ...settings.levels, ...plan.levels },
    } : undefined;
    const writes: StorageWrite[] = records.map(([id, progress]) => [localStorage, progressKey(id), JSON.stringify({
      ...progress, resetSequence: loadProgress(id).resetSequence,
    })]);
    if (settingsPatch) writes.push([localStorage, SETTINGS_KEY, JSON.stringify(settingsPatch)]);
    const result = writeTogether(writes);
    if (!result.ok) {
      refreshStore();
      return { ok: false, error: result.rollbackFailed ? "瀏覽器拒絕還原原有資料。" :
        `瀏覽器無法寫入備份（${result.error instanceof Error ? result.error.message : "儲存錯誤"}）。請重新嘗試。` };
    }
    for (const [id] of records) clearRetryWrites(id);
    state = { ...state, saveError: false };
    refreshStore();
    return { ok: true, cards: records.reduce((sum, [, progress]) => sum + Object.keys(progress.cards).length, 0) };
  }).catch(() => ({ ok: false, error: "瀏覽器無法儲存備份。請重新嘗試。" }));
}

export function resetProgress(): Promise<CommitResult> {
  const datasetId = state.progress.datasetId;
  const version = loadedVersion;
  return serialized<CommitResult>(() => {
    if (version && version < highestVersion(datasetId)) {
      if (state.progress.datasetId === datasetId) refreshStore();
      return "outdated";
    }
    const progress = emptyProgress(datasetId);
    progress.resetSequence = (loadProgress(datasetId).resetSequence % Number.MAX_SAFE_INTEGER) + 1;
    if (!write(progressKey(datasetId), progress)) {
      saveStatus(true);
      return "failed";
    }
    clearRetryWrites(datasetId);
    const saveError = retryWrites.size > 0;
    if (state.progress.datasetId === datasetId) {
      state = { ...state, progress, saveError };
      emit();
    } else saveStatus(saveError);
    return "saved";
  }).catch(() => {
    saveStatus(true);
    return "failed";
  });
}
