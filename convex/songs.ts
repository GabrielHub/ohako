import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { roomByCode } from "./lib";

const MAX_QUEUED = 100;
const VIDEO_ID = /^[\w-]{11}$/;

export const list = query({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const room = await roomByCode(ctx, code);
    if (!room) return null;
    const current = room.currentId ? await ctx.db.get("songs", room.currentId) : null;
    const upNext = await ctx.db
      .query("songs")
      .withIndex("by_room_state_order", (q) => q.eq("roomId", room._id).eq("state", "queued"))
      .take(MAX_QUEUED);
    const failed = await ctx.db
      .query("songs")
      .withIndex("by_room_state_order", (q) => q.eq("roomId", room._id).eq("state", "failed"))
      .order("desc")
      .take(3);
    return { current, upNext, failed };
  },
});

export const add = mutation({
  args: {
    code: v.string(),
    videoId: v.string(),
    title: v.string(),
    channel: v.string(),
    durationSec: v.optional(v.number()),
    singer: v.string(),
  },
  handler: async (ctx, args) => {
    const room = await roomByCode(ctx, args.code);
    if (!room) throw new ConvexError("This room has closed. Start a new one on the host screen.");
    if (!VIDEO_ID.test(args.videoId)) throw new ConvexError("That isn't a YouTube video.");
    if (room.queued >= MAX_QUEUED) {
      throw new ConvexError("The queue is full. Sing a few before adding more.");
    }

    const now = Date.now();
    const startsNow = room.currentId === undefined;
    const songId = await ctx.db.insert("songs", {
      roomId: room._id,
      videoId: args.videoId,
      title: args.title.trim().slice(0, 200) || "Untitled video",
      channel: args.channel.trim().slice(0, 100),
      durationSec: args.durationSec,
      singer: args.singer.trim().slice(0, 24) || "Someone",
      state: startsNow ? "playing" : "queued",
      order: now,
    });

    if (startsNow) {
      await ctx.db.patch("rooms", room._id, {
        currentId: songId,
        status: "playing",
        progress: undefined,
        touchedAt: now,
      });
    } else {
      await ctx.db.patch("rooms", room._id, { queued: room.queued + 1, touchedAt: now });
    }
    return songId;
  },
});

export const remove = mutation({
  args: { songId: v.id("songs") },
  handler: async (ctx, { songId }) => {
    const song = await ctx.db.get("songs", songId);
    if (!song || song.state !== "queued") return null;
    await ctx.db.delete("songs", songId);
    const room = await ctx.db.get("rooms", song.roomId);
    if (room) await ctx.db.patch("rooms", room._id, { queued: Math.max(0, room.queued - 1) });
    return null;
  },
});

/** Moves a waiting song to the front of the queue. */
export const singNext = mutation({
  args: { songId: v.id("songs") },
  handler: async (ctx, { songId }) => {
    const song = await ctx.db.get("songs", songId);
    if (!song || song.state !== "queued") return null;
    const first = await ctx.db
      .query("songs")
      .withIndex("by_room_state_order", (q) => q.eq("roomId", song.roomId).eq("state", "queued"))
      .first();
    if (!first || first._id === songId) return null;
    await ctx.db.patch("songs", songId, { order: first.order - 1 });
    return null;
  },
});
