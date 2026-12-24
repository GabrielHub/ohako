import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { callUp, roomByCode } from "./lib";
import { arrange, firstOrderOf, nextRound, orderIn, roundOf, sameSinger } from "./turns";

const MAX_QUEUED = 100;
const VIDEO_ID = /^[\w-]{11}$/;
/** How long someone keeps their place after their video wouldn't play. */
const RETRY_WINDOW_MS = 20 * 60 * 1000;

/**
 * The queue. Takes the room's id, not its code, so it never reads the room itself: that
 * changes with every fader move, and each change would send the whole queue out again.
 */
export const list = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, { roomId }) => {
    const inState = (state: Doc<"songs">["state"]) =>
      ctx.db
        .query("songs")
        .withIndex("by_room_state_order", (q) => q.eq("roomId", roomId).eq("state", state));
    const current = await inState("playing").first();
    const upNext = await inState("queued").take(MAX_QUEUED);
    const failed = await inState("failed").order("desc").take(3);
    return { current, upNext, failed };
  },
});

/** Songs that have been sung or skipped, latest first. */
export const history = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, { roomId }) => {
    const ended = await ctx.db
      .query("songs")
      .withIndex("by_room_endedAt", (q) => q.eq("roomId", roomId).gt("endedAt", 0))
      .order("desc")
      .take(60);
    return ended.filter((song) => song.state === "done" || song.state === "skipped").slice(0, 40);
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
    const singer = args.singer.trim().slice(0, 24) || "Someone";
    const startsNow = room.currentId === undefined;
    const songId = await ctx.db.insert("songs", {
      roomId: room._id,
      videoId: args.videoId,
      title: args.title.trim().slice(0, 200) || "Untitled video",
      channel: args.channel.trim().slice(0, 100),
      durationSec: args.durationSec,
      singer,
      state: startsNow ? "playing" : "queued",
      order:
        (await reclaimTurn(ctx, room, singer, now)) ?? (await joinQueue(ctx, room, singer, now)),
    });

    if (startsNow) await callUp(ctx, room, songId);
    else await ctx.db.patch("rooms", room._id, { queued: room.queued + 1, touchedAt: now });
    return songId;
  },
});

/** If this singer's last video wouldn't play, their next pick takes the place it had. */
async function reclaimTurn(ctx: MutationCtx, room: Doc<"rooms">, singer: string, now: number) {
  const failed = await ctx.db
    .query("songs")
    .withIndex("by_room_state_order", (q) => q.eq("roomId", room._id).eq("state", "failed"))
    .order("desc")
    .take(20);
  const lost = failed.find(
    (song) => sameSinger(song.singer, singer) && now - (song.endedAt ?? 0) < RETRY_WINDOW_MS,
  );
  if (!lost) return null;
  await ctx.db.delete("songs", lost._id);
  return lost.order;
}

/** Where a new song goes: the end of the singer's next round, or simply the end. */
async function joinQueue(ctx: MutationCtx, room: Doc<"rooms">, singer: string, now: number) {
  const queued = await waiting(ctx, room);
  const { floor, taken } = await thisRound(ctx, room);
  if (room.takeTurns !== false) {
    return orderIn(nextRound(singer, [...taken, ...queued], floor), now);
  }
  const last = queued.at(-1);
  return orderIn(Math.max(floor, last ? roundOf(last.order) : 0), now);
}

async function waiting(ctx: MutationCtx, room: Doc<"rooms">) {
  return await ctx.db
    .query("songs")
    .withIndex("by_room_state_order", (q) => q.eq("roomId", room._id).eq("state", "queued"))
    .take(MAX_QUEUED);
}

/** The round being sung, and who has already had their turn in it. */
async function thisRound(ctx: MutationCtx, room: Doc<"rooms">) {
  const done = () =>
    ctx.db
      .query("songs")
      .withIndex("by_room_state_order", (q) => q.eq("roomId", room._id).eq("state", "done"));
  const current = room.currentId ? await ctx.db.get("songs", room.currentId) : null;
  const latest = await done().order("desc").first();
  // Not just the current song's round: one put back from early on would wind the night back.
  const floor = Math.max(roundOf(current?.order ?? 0), roundOf(latest?.order ?? 0));
  const sung = await ctx.db
    .query("songs")
    .withIndex("by_room_state_order", (q) =>
      q.eq("roomId", room._id).eq("state", "done").gte("order", firstOrderOf(floor)),
    )
    .order("desc")
    .take(200);
  return { floor, taken: current ? [...sung, current] : sung };
}

/** Moves a singer's next song up to `place`, and each one after it into the place before. */
async function moveUp(ctx: MutationCtx, room: Doc<"rooms">, singer: string, place: number) {
  for (const later of await waiting(ctx, room)) {
    if (later.order <= place || !sameSinger(later.singer, singer)) continue;
    await ctx.db.patch("songs", later._id, { order: place });
    place = later.order;
  }
}

/**
 * A song given up on early doesn't use up its singer's turn. If they have another waiting, it
 * goes where a new pick would: the end of the round being sung.
 */
export async function keepTurn(
  ctx: MutationCtx,
  room: Doc<"rooms">,
  song: Doc<"songs">,
  now: number,
) {
  if (room.takeTurns === false) return;
  const { floor, taken } = await thisRound(ctx, { ...room, currentId: undefined });
  const round = nextRound(song.singer, taken, Math.max(floor, roundOf(song.order)));
  await moveUp(ctx, room, song.singer, orderIn(round, now));
}

/** Switches turn-taking on or off. Turning it on also reorders the songs already waiting. */
export const setTakeTurns = mutation({
  args: { code: v.string(), on: v.boolean() },
  handler: async (ctx, { code, on }) => {
    const room = await roomByCode(ctx, code);
    if (!room || (room.takeTurns !== false) === on) return null;
    await ctx.db.patch("rooms", room._id, { takeTurns: on });
    if (!on) return null;
    const queued = await waiting(ctx, room);
    const { floor, taken } = await thisRound(ctx, room);
    const orders = arrange(queued, taken, floor, Date.now());
    for (const [index, song] of queued.entries()) {
      await ctx.db.patch("songs", song._id, { order: orders[index] });
    }
    return null;
  },
});

export const remove = mutation({
  args: { songId: v.id("songs") },
  handler: async (ctx, { songId }) => {
    const song = await ctx.db.get("songs", songId);
    if (!song || song.state !== "queued") return null;
    const room = await ctx.db.get("rooms", song.roomId);
    if (!room) return null;
    if (room.takeTurns !== false) await moveUp(ctx, room, song.singer, song.order);
    await ctx.db.delete("songs", songId);
    await ctx.db.patch("rooms", room._id, { queued: Math.max(0, room.queued - 1) });
    return null;
  },
});

/** Moves a waiting song to the front of the queue. */
export const singNext = mutation({
  args: { songId: v.id("songs") },
  handler: async (ctx, { songId }) => {
    const song = await ctx.db.get("songs", songId);
    if (!song || song.state !== "queued") return null;
    const first = await firstWaiting(ctx, song.roomId);
    if (!first || first._id === songId) return null;
    await ctx.db.patch("songs", songId, { order: first.order - 1 });
    return null;
  },
});

/** Returns a skipped song to the front of the queue, or starts it if nothing is playing. */
export const putBack = mutation({
  args: { songId: v.id("songs") },
  handler: async (ctx, { songId }) => {
    const song = await ctx.db.get("songs", songId);
    if (!song || song.state !== "skipped") return null;
    const room = await ctx.db.get("rooms", song.roomId);
    if (!room) return null;
    if (room.currentId === undefined) {
      await ctx.db.patch("songs", songId, { state: "playing", endedAt: undefined });
      await callUp(ctx, room, songId);
      return null;
    }
    if (room.queued >= MAX_QUEUED) {
      throw new ConvexError("The queue is full. Sing a few before adding more.");
    }
    const first = await firstWaiting(ctx, room._id);
    await ctx.db.patch("songs", songId, {
      state: "queued",
      order: first ? first.order - 1 : song.order,
      endedAt: undefined,
    });
    await ctx.db.patch("rooms", room._id, { queued: room.queued + 1, touchedAt: Date.now() });
    return null;
  },
});

async function firstWaiting(ctx: MutationCtx, roomId: Doc<"rooms">["_id"]) {
  return await ctx.db
    .query("songs")
    .withIndex("by_room_state_order", (q) => q.eq("roomId", roomId).eq("state", "queued"))
    .first();
}
