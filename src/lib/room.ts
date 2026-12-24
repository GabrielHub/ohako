import { useCallback, useEffect, useRef, useState } from "react";
import type { Doc } from "../../convex/_generated/dataModel";

declare const __LAN_HOST__: string;

export type Room = Doc<"rooms">;
export type Song = Doc<"songs">;

export const CODE_LENGTH = 4;

export function normalizeCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, CODE_LENGTH);
}

/**
 * The address phones should open. In development the page runs on "localhost", which only
 * means something on this computer, so the link uses the computer's network address.
 */
export function joinOrigin(): string {
  const { protocol, hostname, port, origin } = window.location;
  const local = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  if (local && __LAN_HOST__) return `${protocol}//${__LAN_HOST__}${port ? `:${port}` : ""}`;
  return origin;
}

export function joinUrl(code: string): string {
  return `${joinOrigin()}/r/${code}`;
}

/** The join address without the protocol, for reading off a screen. */
export function joinHost(): string {
  return joinOrigin().replace(/^https?:\/\//, "");
}

export function formatDuration(totalSeconds: number | undefined): string {
  if (totalSeconds === undefined || !Number.isFinite(totalSeconds)) return "";
  const seconds = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Where the current song is right now, in seconds, worked out from the host's last report. */
export function estimatePosition(room: Room, now: number): number | null {
  if (!room.progress) return null;
  const { position, duration, at } = room.progress;
  const elapsed = room.status === "playing" ? Math.max(0, (now - at) / 1000) : 0;
  return Math.min(duration, position + elapsed);
}

/** How far through the current song the room is, 0 to 1. Re-renders a few times a second. */
export function useSongFraction(room: Room | null | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  const ticking = room?.status === "playing" && room.progress !== undefined;
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [ticking]);

  if (!room?.progress || room.progress.duration <= 0) return 0;
  // While paused the stored position is exact, so the clock doesn't matter.
  const position = estimatePosition(room, ticking ? Math.max(now, room.progress.at) : now) ?? 0;
  return Math.min(1, Math.max(0, position / room.progress.duration));
}

const NAME_KEY = "ohako.name";

export function loadName(): string {
  try {
    return window.localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveName(name: string): void {
  try {
    window.localStorage.setItem(NAME_KEY, name);
  } catch {
    // Private browsing can refuse storage; the name then lasts for this visit only.
  }
}

/**
 * Where to pick a song up after a reload. This computer's own note is exact, but it's only
 * right if it agrees with the room's, which is up to 15 seconds behind: another screen may
 * have played the song since, or someone may have started it over.
 */
export function resumePosition(saved: number | null, reported: number | undefined): number {
  if (reported === undefined) return saved ?? 0;
  if (saved !== null && saved >= reported && saved - reported < 20) return saved;
  return reported;
}

/**
 * Says whether the song started within the last second. Start turns into Pause as the
 * countdown ends, so a tap meant for one can land on the other.
 */
export function useJustBegan(room: Room): () => boolean {
  const { status } = room;
  const before = useRef(status);
  const beganAt = useRef(0);
  useEffect(() => {
    if (before.current === "ready" && status === "playing") beganAt.current = Date.now();
    before.current = status;
  }, [status]);
  return useCallback(() => Date.now() - beganAt.current < 1000, []);
}

/** 1 → "1st", 12 → "12th", 23 → "23rd" */
export function ordinal(n: number): string {
  const teens = n % 100 >= 11 && n % 100 <= 13;
  const ending = teens ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${ending}`;
}
