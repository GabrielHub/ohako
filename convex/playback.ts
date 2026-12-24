import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { callUp, clamp, positionAt, roomByCode } from "./lib";
import { keepTurn } from "./songs";

/** An unconfirmed skip this soon after the song changed was meant for the song before it. */
const LATE_SKIP_MS = 3000;

/**
 * Ends the current song and calls up the singer of the next one.
 *
 * `fromId` is the song the caller believes is playing. If the room has already moved on
 * (two phones pressed skip, or the video ended as someone skipped), this does nothing.
 */
export const advance = mutation({
  args: {
    code: v.string(),
    fromId: v.id("songs"),
    outcome: v.union(v.literal("done"), v.literal("skipped"), v.literal("failed")),
    /** The person was asked whether to skip this very song, so it isn't a stray press. */
    confirmed: v.optional(v.boolean()),
  },
  handler: async (ctx, { code, fromId, outcome, confirmed }) => {
    const room = await roomByCode(ctx, code);
    if (!room || room.currentId !== fromId) return null;
    const now = Date.now();
    // The second of two people skipping the same song has often just been shown the next one.
    const justChanged = now - (room.changedAt ?? 0) < LATE_SKIP_MS;
    if (outcome === "skipped" && !confirmed && justChanged) return null;

    // Cutting a long outro is a skip too, but the singer has had their turn.
    const position = positionAt(room, now);
    const sung = position !== null && position > (room.progress?.duration ?? 0) / 2;
    const state = outcome === "skipped" && sung ? "done" : outcome;
    await ctx.db.patch("songs", fromId, { state, endedAt: now });
    const ended = state === "skipped" ? await ctx.db.get("songs", fromId) : null;
    if (ended) await keepTurn(ctx, room, ended, now);
    const next = await ctx.db
      .query("songs")
      .withIndex("by_room_state_order", (q) => q.eq("roomId", room._id).eq("state", "queued"))
      .first();

    if (next) {
      await ctx.db.patch("songs", next._id, { state: "playing" });
      await callUp(ctx, room, next._id, {
        queued: Math.max(0, room.queued - 1),
        changedAt: now,
      });
    } else {
      await ctx.db.patch("rooms", room._id, {
        currentId: undefined,
        status: "idle",
        progress: undefined,
        queued: 0,
        touchedAt: now,
      });
    }
    return null;
  },
});

// The controls below name the song they were pressed for. A phone that was offline sends its
// taps when it reconnects, and by then someone else may be singing.

/** Ends the handover and starts the video: the countdown ran out, or someone pressed start. */
export const begin = mutation({
  args: { code: v.string(), songId: v.id("songs") },
  handler: async (ctx, { code, songId }) => {
    const room = await roomByCode(ctx, code);
    if (!room || room.currentId !== songId || room.status !== "ready") return null;
    await ctx.db.patch("rooms", room._id, { status: "playing" });
    return null;
  },
});

export const setPaused = mutation({
  args: { code: v.string(), songId: v.id("songs"), paused: v.boolean() },
  handler: async (ctx, { code, songId, paused }) => {
    const room = await roomByCode(ctx, code);
    if (!room || room.currentId !== songId || room.status === "ready") return null;
    const status = paused ? "paused" : "playing";
    if (room.status === status) return null;

    // Freeze or restart the clock phones use to draw progress.
    const now = Date.now();
    const position = positionAt(room, now);
    const progress =
      room.progress && position !== null ? { ...room.progress, position, at: now } : undefined;
    await ctx.db.patch("rooms", room._id, { status, progress });
    return null;
  },
});

export const startOver = mutation({
  args: { code: v.string(), songId: v.id("songs") },
  handler: async (ctx, { code, songId }) => {
    const room = await roomByCode(ctx, code);
    if (!room || room.currentId !== songId || room.status === "ready") return null;
    await ctx.db.patch("rooms", room._id, {
      restartCount: room.restartCount + 1,
      status: "playing",
      progress: room.progress
        ? { position: 0, duration: room.progress.duration, at: Date.now() }
        : undefined,
    });
    return null;
  },
});

/** The host screen reports where the video is whenever it starts, pauses or seeks. */
export const reportProgress = mutation({
  args: {
    code: v.string(),
    songId: v.id("songs"),
    position: v.number(),
    duration: v.number(),
  },
  handler: async (ctx, { code, songId, position, duration }) => {
    const room = await roomByCode(ctx, code);
    if (!room || room.currentId !== songId) return null;
    const safeDuration = clamp(duration, 0, 24 * 60 * 60);
    await ctx.db.patch("rooms", room._id, {
      progress: {
        position: clamp(position, 0, safeDuration),
        duration: safeDuration,
        at: Date.now(),
      },
    });
    return null;
  },
});
