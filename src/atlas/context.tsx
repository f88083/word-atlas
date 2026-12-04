import { createContext, useContext, useEffect, useState } from "react";
import type { Atlas } from "./types";

export const AtlasContext = createContext<Atlas | null>(null);
export const PracticeGuardContext = createContext<(active: boolean) => void>(() => undefined);

export function useAtlas() {
  const a = useContext(AtlasContext);
  if (!a) throw new Error("Atlas not loaded");
  return a;
}

/** Full entry for an id; returns the cached copy synchronously when available. */
export function useEntry(id: string | null | undefined) {
  const atlas = useAtlas();
  const [result, setResult] = useState<{ atlas: Atlas; id: string; error?: string }>();
  const [request, retry] = useState(0);
  useEffect(() => {
    if (!id) return;
    if (atlas.peek(id)) return;
    let live = true;
    atlas.entry(id).then(
      () => live && setResult({ atlas, id }),
      (e: Error) => live && setResult({ atlas, id, error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [atlas, id, request]);
  const error = result?.atlas === atlas && result.id === id ? result.error : null;
  return { entry: id ? atlas.peek(id) : undefined, error, retry: () => {
    setResult(undefined);
    retry((n) => n + 1);
  } };
}

/** Warm the chunks for a list of ids (e.g. a learning session). */
export function prefetch(atlas: Atlas, ids: string[]) {
  return Promise.all(ids.map((id) => atlas.entry(id).catch(() => null)));
}
