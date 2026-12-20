import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { clamp, roomByCode } from "./lib";

/**
 * Ends the current song and starts the next one in the queue.
 *
 * `fromId` is the song the caller believes is playing. If the room has already moved on
 * (two phones pressed skip, or the video ended as someone skipped), this does nothing.
 */
export const advance = mutation({
  args: {
    code: v.string(),
    fromId: v.id("songs"),
    outcome: v.union(v.literal("done"), v.literal("skipped"), v.literal("failed")),
  },
  handler: async (ctx, { code, fromId, outcome }) => {
    const room = await roomByCode(ctx, code);
    if (!room || room.currentId !== fromId) return null;

    await ctx.db.patch("songs", fromId, { state: outcome });
    const next = await ctx.db
      .query("songs")
      .withIndex("by_room_state_order", (q) => q.eq("roomId", room._id).eq("state", "queued"))
      .first();
    const now = Date.now();

    if (next) {
      await ctx.db.patch("songs", next._id, { state: "playing" });
      await ctx.db.patch("rooms", room._id, {
        currentId: next._id,
        status: "playing",
        progress: undefined,
        queued: Math.max(0, room.queued - 1),
        touchedAt: now,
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

export const setPaused = mutation({
  args: { code: v.string(), paused: v.boolean() },
  handler: async (ctx, { code, paused }) => {
    const room = await roomByCode(ctx, code);
    if (!room || room.currentId === undefined) return null;
    const status = paused ? "paused" : "playing";
    if (room.status === status) return null;

    // Freeze or restart the clock phones use to draw progress.
    let progress = room.progress;
    if (progress) {
      const now = Date.now();
      const position = paused
        ? Math.min(progress.duration, progress.position + (now - progress.at) / 1000)
        : progress.position;
      progress = { position, duration: progress.duration, at: now };
    }
    await ctx.db.patch("rooms", room._id, { status, progress });
    return null;
  },
});

export const startOver = mutation({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const room = await roomByCode(ctx, code);
    if (!room || room.currentId === undefined) return null;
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
