import type { Atlas, Entry, IndexRow, WordRef } from "./types";
import { MEDIA } from "./types";
import { IELTS_ID, PUBLIC_DATASETS } from "./datasets";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const url = (p: string) => `${BASE}/atlas/${p}`;

interface IndexFile {
  id: string;
  name: string;
  count: number;
  examples: number;
  illustrated: number;
  chunk: number;
  topics: [string, string][];
  cefr: string[];
  words: IndexRow[];
  version: number;
  entriesPath: string;
  assets?: Record<string, NonNullable<Entry["media"]>>;
}

export interface DatasetInfo {
  id: string;
  name: string;
  index: string;
}

async function readJson<T>(path: string, label: string, fresh = false): Promise<T> {
  try {
    const res = await fetch(url(path), fresh ? { cache: "no-cache" } : undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json() as T;
  } catch (error) {
    throw new Error(`${label}載入失敗（${error instanceof Error ? error.message : "網路錯誤"}）`);
  }
}

export async function loadCatalog(): Promise<DatasetInfo[]> {
  const { datasets } = await readJson<{ datasets: DatasetInfo[] }>("catalog.json", "詞庫目錄", true);
  if (!Array.isArray(datasets) || datasets.length !== PUBLIC_DATASETS.length || PUBLIC_DATASETS.some((id) =>
    datasets.filter((item) => item?.id === id && item.name && item.index === (id === IELTS_ID ? "index.json" : `${id}/index.json`)).length !== 1
  )) throw new Error("詞庫目錄格式無效");
  return datasets;
}

export async function loadOpenAtlas(info: DatasetInfo): Promise<Atlas> {
  const idx = await readJson<IndexFile>(info.index, `${info.name}詞庫索引`, true);
  const prefix = info.id === IELTS_ID ? "" : `${info.id}/`;
  if (!idx || idx.id !== info.id || !Number.isSafeInteger(idx.version) || idx.version < 1 ||
      !Number.isSafeInteger(idx.chunk) || idx.chunk < 1 || !Array.isArray(idx.cefr) || !Array.isArray(idx.topics) ||
      !Array.isArray(idx.words) || idx.count !== idx.words.length ||
      idx.entriesPath !== `${prefix}versions/${idx.version}/entries`)
    throw new Error(`${info.name}詞庫索引格式無效`);
  const words: WordRef[] = idx.words.map((r, order) => ({
    id: r[0],
    word: r[1],
    zh: r[2],
    ipa: r[3],
    cefr: r[4],
    topic: r[5],
    media: r[6],
    order,
  }));
  const byId = new Map(words.map((w) => [w.id, w]));
  if (byId.size !== words.length) throw new Error(`${info.name}詞庫索引有重複詞條`);
  const cache = new Map<string, Entry>();
  const pending = new Map<number, Promise<void>>();

  const loadChunk = (n: number) => {
    let p = pending.get(n);
    if (!p) {
      p = readJson<Entry[]>(`${idx.entriesPath}/${n}.json`, "詞條")
        .then((list) => {
          const expected = words.slice(n * idx.chunk, (n + 1) * idx.chunk);
          if (!Array.isArray(list) || expected.length !== list.length ||
              list.some((entry, i) => entry?.id !== expected[i].id || !entry.senses?.length || !Array.isArray(entry.ex)))
            throw new Error("詞條分塊與目前索引不符");
          list.forEach((e) => cache.set(e.id, e));
        })
        .catch((e) => {
          pending.delete(n);
          throw e;
        });
      pending.set(n, p);
    }
    return p;
  };
  const asset = (ref: WordRef | Entry, key: keyof NonNullable<Entry["media"]>) => {
    const assets = idx.assets?.[ref.id];
    if (assets) return assets[key] ? url(assets[key]) : null;
    if (idx.id !== IELTS_ID) return null;
    const flags = "m" in ref ? ref.m : ref.media;
    if (key === "img" || key === "thumb") return flags & MEDIA.img ? url(`${key}/${ref.id}.webp`) : null;
    return flags & MEDIA[key] ? url(`audio/${key}/${ref.id}.mp3`) : null;
  };

  return {
    id: idx.id,
    name: info.name,
    kind: "open",
    version: idx.version,
    count: idx.count,
    examples: idx.examples,
    illustrated: idx.illustrated,
    topics: idx.topics,
    cefr: idx.cefr,
    words,
    byId,
    peek: (id) => cache.get(id),
    async entry(id) {
      const hit = cache.get(id);
      if (hit) return hit;
      const ref = byId.get(id);
      if (!ref) throw new Error(`沒有找到詞條 ${id}`);
      await loadChunk(Math.floor(ref.order / idx.chunk));
      const e = cache.get(id);
      if (!e) throw new Error(`沒有找到詞條 ${id}`);
      return e;
    },
    img: (ref, size = "full") => (size === "thumb" ? asset(ref, "thumb") : null) ?? asset(ref, "img"),
    audio: asset,
  };
}

/** Rows from the legacy private catalog served only by the local dev server. */
interface PrivateWord {
  id: string;
  seq: number;
  word: string;
  meaning: string;
  phonetic: string;
  sentence: string;
  translation: string;
  hint: string;
  image?: string | null;
  uk?: string | null;
  us?: string | null;
  sentenceAudio?: string | null;
}

export async function loadPrivateAtlas(open: Atlas | null): Promise<Atlas | null> {
  let res: Response;
  try {
    res = await fetch("/local/catalog.json", { cache: "no-store" });
  } catch {
    return null;
  }
  if (!res.ok || !(res.headers.get("content-type") || "").includes("json")) return null;
  const cat = (await res.json()) as { id: string; name: string; words: PrivateWord[] };
  const entries = new Map<string, Entry>();
  const twins = new Map(open?.words.map((o) => [o.word.toLowerCase(), o]) ?? []);
  const words: WordRef[] = cat.words.map((w, order) => {
    const twin = twins.get(w.word.toLowerCase());
    const pos = (w.meaning.match(/·\s*([a-z]+\.)\s*$/) || [])[1] || "";
    const zh = w.meaning.replace(/\s*·\s*[a-z]+\.\s*$/, "");
    entries.set(w.id, {
      id: w.id,
      w: w.word,
      uk: w.phonetic,
      us: "",
      senses: [{ pos, zh, en: "" }],
      ex: w.sentence ? [{ en: w.sentence, zh: w.translation }] : [],
      col: [],
      fam: [],
      syn: [],
      ant: [],
      tip: w.hint,
      cefr: twin ? (open?.cefr[twin.cefr] ?? "B1") : "B1",
      topic: twin ? (open?.topics[twin.topic]?.[0] ?? "thinking") : "thinking",
      m: (w.image ? MEDIA.img : 0) | (w.uk ? MEDIA.uk : 0) | (w.us ? MEDIA.us : 0) | (w.sentenceAudio ? MEDIA.ex : 0),
      media: { img: w.image, uk: w.uk, us: w.us, ex: w.sentenceAudio },
    });
    return {
      id: w.id,
      word: w.word,
      zh: `${pos} ${zh}`.trim(),
      ipa: w.phonetic,
      cefr: twin?.cefr ?? 2,
      topic: twin?.topic ?? 16,
      media: entries.get(w.id)!.m,
      order,
    };
  });
  const byId = new Map(words.map((w) => [w.id, w]));
  const pick = (ref: WordRef | Entry) => entries.get(ref.id)?.media;
  return {
    id: cat.id,
    name: cat.name,
    kind: "private",
    version: 1,
    count: words.length,
    examples: [...entries.values()].reduce((n, e) => n + e.ex.length, 0),
    illustrated: words.filter((w) => w.media & MEDIA.img).length,
    topics: open?.topics ?? [["thinking", "綜合"]],
    cefr: open?.cefr ?? ["A1", "A2", "B1", "B2", "C1", "C2"],
    words,
    byId,
    peek: (id) => entries.get(id),
    entry: async (id) => {
      const e = entries.get(id);
      if (!e) throw new Error(`沒有找到詞條 ${id}`);
      return e;
    },
    img: (ref) => pick(ref)?.img ?? null,
    audio: (ref, kind) => pick(ref)?.[kind] ?? null,
  };
}
