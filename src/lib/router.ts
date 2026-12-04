import { useSyncExternalStore } from "react";
import { IELTS_ID } from "../atlas/datasets";

export type Route =
  | { page: "today" }
  | { page: "atlas"; topic?: string; level?: string; q?: string; view?: string }
  | { page: "learn" }
  | { page: "practice" }
  | { page: "me" }
  | { page: "about" };

export interface Location {
  route: Route;
  word: string | null;
  dataset: string | null;
}

export function parse(hash: string): Location {
  const [path, query = ""] = hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  const word = params.get("w");
  const dataset = params.get("dataset") ?? (word ? IELTS_ID : null);
  const seg = path.split("/").filter(Boolean);
  let route: Route = { page: "today" };
  if (seg[0] === "atlas")
    route = { page: "atlas", topic: params.get("topic") || undefined, level: params.get("level") || undefined, q: params.get("q") || undefined, view: params.get("view") || undefined };
  else if (seg[0] === "learn") route = { page: "learn" };
  else if (seg[0] === "practice") route = { page: "practice" };
  else if (seg[0] === "me") route = { page: "me" };
  else if (seg[0] === "about") route = { page: "about" };
  else if (seg[0] === "w" && seg[1]) {
    let id = seg[1];
    try { id = decodeURIComponent(id); } catch { /* Show the missing word. */ }
    return { route: { page: "atlas" }, word: id, dataset: IELTS_ID };
  }
  return { route, word, dataset };
}

export function href(route: Route, word?: string | null, dataset = loc.dataset) {
  const params = new URLSearchParams();
  if (route.page === "atlas") {
    if (route.topic) params.set("topic", route.topic);
    if (route.level) params.set("level", route.level);
    if (route.q) params.set("q", route.q);
    if (route.view) params.set("view", route.view);
  }
  if (word) {
    if (dataset) params.set("dataset", dataset);
    params.set("w", word);
  }
  const query = params.toString();
  return `#/${route.page === "today" ? "" : route.page}${query ? `?${query}` : ""}`;
}

interface HistoryEntry {
  dataset: string;
  position: number;
}

function historyEntry(): HistoryEntry | null {
  const entry = history.state?.wordAtlas;
  return entry && Number.isSafeInteger(entry.position) && typeof entry.dataset === "string" ? entry : null;
}

let loc = parse(location.hash);
let position = historyEntry()?.position ?? 0;
let committedUrl = location.href;
const subscribers = new Set<() => void>();

interface SwitchNavigation {
  restore: Promise<void>;
  apply: () => void;
}

let onNavigate: ((next: Location, navigation: SwitchNavigation) => void) | undefined;
let pendingTravel: { position: number; done: Promise<void>; resolve: () => void } | undefined;
let lastEventUrl = location.href;
let lastEventPosition = historyEntry()?.position;

function publish(next: Location, url = location.href) {
  loc = next;
  committedUrl = url;
  lastEventUrl = location.href;
  lastEventPosition = historyEntry()?.position;
  subscribers.forEach((listener) => listener());
}

function record(dataset: string, index: number, url: string, replace: boolean) {
  const state = { ...history.state, wordAtlas: { dataset, position: index } };
  if (replace) history.replaceState(state, "", url);
  else history.pushState(state, "", url);
}

function travel(delta: number, target: number) {
  pendingTravel?.resolve();
  let resolve!: () => void;
  const done = new Promise<void>((settled) => { resolve = settled; });
  pendingTravel = { position: target, done, resolve };
  history.go(delta);
  return done;
}

export async function waitForHistory() {
  while (pendingTravel) await pendingTravel.done;
}

function browserNavigation() {
  const saved = historyEntry();
  if (pendingTravel && saved?.position === pendingTravel.position) {
    const { resolve } = pendingTravel;
    pendingTravel = undefined;
    lastEventUrl = location.href;
    lastEventPosition = saved?.position;
    resolve();
    return;
  }
  if (lastEventUrl === location.href && lastEventPosition === saved?.position) return;
  lastEventUrl = location.href;
  lastEventPosition = saved?.position;
  const next = parse(location.hash);
  next.dataset ??= saved?.dataset ?? loc.dataset;
  if (!loc.dataset || !next.dataset) {
    publish(next);
    return;
  }
  if (next.dataset === loc.dataset) {
    position = saved?.position ?? position + 1;
    record(next.dataset, position, location.href, true);
    publish(next);
    return;
  }
  if (!onNavigate) return;
  const targetUrl = location.href;
  const origin = position;
  const target = saved?.position ?? origin + 1;
  const delta = target - origin;
  if (!saved) {
    record(next.dataset, target, targetUrl, true);
    lastEventPosition = target;
  }
  if (!delta) {
    record(loc.dataset, origin, committedUrl, true);
    lastEventUrl = location.href;
    lastEventPosition = historyEntry()?.position;
  }
  onNavigate(next, {
    restore: delta ? travel(-delta, origin) : Promise.resolve(),
    apply: () => {
      if (delta && position === origin) {
        position = target;
        travel(delta, target);
        publish(next, targetUrl);
      } else {
        goToDataset(next);
      }
    },
  });
}

window.addEventListener("popstate", browserNavigation);
window.addEventListener("hashchange", browserNavigation);
document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const link = (event.target as Element | null)?.closest("a[href^='#/']");
  if (!link || link.hasAttribute("target")) return;
  const hash = link.getAttribute("href")!;
  const next = parse(hash);
  if (next.dataset && loc.dataset && next.dataset !== loc.dataset && onNavigate) {
    event.preventDefault();
    onNavigate(next, { restore: Promise.resolve(), apply: () => goToDataset(next) });
  } else if (loc.dataset) {
    event.preventDefault();
    if (location.hash !== hash) goToDataset({ ...next, dataset: loc.dataset });
  }
});

export const useLocation = () =>
  useSyncExternalStore(
    (listener) => {
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
    () => loc,
  );

export function initialDataset() {
  return loc.dataset ?? historyEntry()?.dataset;
}

export function onDatasetNavigation(handler: typeof onNavigate) {
  onNavigate = handler;
  return () => { if (onNavigate === handler) onNavigate = undefined; };
}

export function goToDataset(next: Location, replace = false, keepUrl = false) {
  if (!next.dataset) return;
  if (!replace) position += 1;
  const url = keepUrl ? location.href : href(next.route, next.word, next.dataset);
  record(next.dataset, position, url, replace);
  publish(next);
}

export function go(route: Route, word?: string | null, replace = false) {
  goToDataset({ route, word: word ?? null, dataset: loc.dataset }, replace);
}

export const openWord = (id: string) => go(loc.route, id);
export const closeWord = () => go(loc.route, null);
export const currentLocation = () => loc;
