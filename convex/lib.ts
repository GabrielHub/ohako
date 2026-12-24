import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export async function roomByCode(ctx: QueryCtx | MutationCtx, code: string) {
  return await ctx.db
    .query("rooms")
    .withIndex("by_code", (q) => q.eq("code", normalizeCode(code)))
    .unique();
}

/** Where the current song is right now, in seconds, or null before the host has reported. */
export function positionAt(room: Doc<"rooms">, now: number): number | null {
  if (!room.progress) return null;
  const { position, duration, at } = room.progress;
  const elapsed = room.status === "playing" ? Math.max(0, (now - at) / 1000) : 0;
  return Math.min(duration, position + elapsed);
}

export function clamp(value: number, low: number, high: number): number {
  if (Number.isNaN(value)) return low;
  return Math.min(high, Math.max(low, value));
}

/**
 * Makes a song the room's current one. It waits in "ready" while the mic changes hands; the
 * host screen counts down and then begins it.
 */
export async function callUp(
  ctx: MutationCtx,
  room: Doc<"rooms">,
  songId: Id<"songs">,
  changes: Partial<Pick<Doc<"rooms">, "queued" | "changedAt">> = {},
) {
  await ctx.db.patch("rooms", room._id, {
    ...changes,
    currentId: songId,
    status: "ready",
    progress: undefined,
    touchedAt: Date.now(),
  });
}
