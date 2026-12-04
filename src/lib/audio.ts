import { duck } from "./sound";

type Playback = "recorded" | "device" | "unavailable" | "stopped";
let current: AbortController | undefined;

export function stopAudio() {
  current?.abort();
  current = undefined;
}

function recording(url: string, rate: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const audio = new Audio(url);
    audio.playbackRate = rate;
    const cancel = () => finish(false);
    const finish = (played: boolean) => {
      signal.removeEventListener("abort", cancel);
      audio.onended = audio.onerror = null;
      audio.pause();
      resolve(played);
    };
    signal.addEventListener("abort", cancel, { once: true });
    audio.onerror = () => finish(false);
    audio.onended = () => finish(true);
    audio.play().catch(() => finish(false));
  });
}

function speech(text: string, accent: "uk" | "us", rate: number, signal: AbortSignal): Promise<boolean> {
  if (!("speechSynthesis" in window) || !text.trim()) return Promise.resolve(false);
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = accent === "uk" ? "en-GB" : "en-US";
    utterance.rate = rate * 0.95;
    const voices = speechSynthesis.getVoices().filter((voice) => voice.lang.replace("_", "-") === utterance.lang);
    utterance.voice = voices.find((voice) => /premium|enhanced|natural|google/i.test(voice.name)) || voices[0] || null;
    const cancel = () => {
      finish(false);
      speechSynthesis.cancel();
    };
    const timeout = window.setTimeout(cancel, 8000);
    const finish = (played: boolean) => {
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      utterance.onend = utterance.onerror = null;
      resolve(played);
    };
    signal.addEventListener("abort", cancel, { once: true });
    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);
    try {
      speechSynthesis.speak(utterance);
    } catch {
      finish(false);
    }
  });
}

/** Play a recording, falling back to the browser voice when it fails. */
export async function play(url: string | null | undefined, text: string, accent: "uk" | "us" = "uk", rate = 1): Promise<Playback> {
  stopAudio();
  const player = new AbortController();
  current = player;
  const { signal } = player;
  duck(true);
  try {
    if (url && await recording(url, rate, signal)) return "recorded";
    if (signal.aborted) return "stopped";
    const spoken = await speech(text, accent, rate, signal);
    return signal.aborted ? "stopped" : spoken ? "device" : "unavailable";
  } finally {
    if (!current || current === player) {
      current = undefined;
      duck(false);
    }
  }
}
