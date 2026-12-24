import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import { clamp, roomByCode } from "./lib";

// No vowels, so codes never spell a word; no letters that sound alike over a loud room.
const CODE_LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
const CODE_LENGTH = 4;
const STALE_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

const DEFAULT_MIX = {
  preset: "ktv",
  micVolume: 70,
  mic1: 80,
  mic2: 80,
  reverb: 30,
  echo: 45,
  echoTime: 240,
  bass: 0,
  treble: 2,
};

export const create = mutation({
  args: {},
  handler: async (ctx): Promise<string> => {
    for (let attempt = 0; attempt < 10; attempt++) {
      let code = "";
      for (let i = 0; i < CODE_LENGTH; i++) {
        code += CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
      }
      const taken = await ctx.db
        .query("rooms")
        .withIndex("by_code", (q) => q.eq("code", code))
        .unique();
      if (taken) continue;
      await ctx.db.insert("rooms", {
        code,
        status: "idle",
        restartCount: 0,
        musicVolume: 80,
        mix: DEFAULT_MIX,
        micCount: 0,
        queued: 0,
        touchedAt: Date.now(),
      });
      return code;
    }
    throw new Error("Couldn't find a free room code. Try again.");
  },
});

export const get = query({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    return await roomByCode(ctx, code);
  },
});

export const setMix = mutation({
  args: {
    code: v.string(),
    patch: v.object({
      preset: v.optional(v.string()),
      micVolume: v.optional(v.number()),
      mic1: v.optional(v.number()),
      mic2: v.optional(v.number()),
      reverb: v.optional(v.number()),
      echo: v.optional(v.number()),
      echoTime: v.optional(v.number()),
      bass: v.optional(v.number()),
      treble: v.optional(v.number()),
    }),
  },
  handler: async (ctx, { code, patch }) => {
    const room = await roomByCode(ctx, code);
    if (!room) return null;
    const next = { ...room.mix, ...patch };
    await ctx.db.patch("rooms", room._id, {
      mix: {
        preset: next.preset.slice(0, 24),
        micVolume: clamp(next.micVolume, 0, 100),
        mic1: clamp(next.mic1, 0, 100),
        mic2: clamp(next.mic2, 0, 100),
        reverb: clamp(next.reverb, 0, 100),
        echo: clamp(next.echo, 0, 100),
        echoTime: clamp(next.echoTime, 60, 600),
        bass: clamp(next.bass, -12, 12),
        treble: clamp(next.treble, -12, 12),
      },
    });
    return null;
  },
});

export const setMusicVolume = mutation({
  args: { code: v.string(), volume: v.number() },
  handler: async (ctx, { code, volume }) => {
    const room = await roomByCode(ctx, code);
    if (!room) return null;
    await ctx.db.patch("rooms", room._id, { musicVolume: clamp(volume, 0, 100) });
    return null;
  },
});

export const setMicsMuted = mutation({
  args: { code: v.string(), muted: v.boolean() },
  handler: async (ctx, { code, muted }) => {
    const room = await roomByCode(ctx, code);
    if (room) await ctx.db.patch("rooms", room._id, { micsMuted: muted });
    return null;
  },
});

/** Makes the calling page the one that plays this room. The latest screen to ask wins. */
export const claimHost = mutation({
  args: { code: v.string(), hostId: v.string() },
  handler: async (ctx, { code, hostId }) => {
    const room = await roomByCode(ctx, code);
    if (room) await ctx.db.patch("rooms", room._id, { hostId: hostId.slice(0, 64), micCount: 0 });
    return null;
  },
});

/** The host screen reports how many mics are live. */
export const setMicCount = mutation({
  args: { code: v.string(), count: v.number() },
  handler: async (ctx, { code, count }) => {
    const room = await roomByCode(ctx, code);
    if (!room) return null;
    const micCount = clamp(Math.round(count), 0, 2);
    if (room.micCount !== micCount) await ctx.db.patch("rooms", room._id, { micCount });
    return null;
  },
});

/** Deletes rooms nobody has sung in for a few days, with their songs. Runs daily. */
export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - STALE_AFTER_MS;
    const stale = await ctx.db
      .query("rooms")
      .withIndex("by_touchedAt", (q) => q.lt("touchedAt", cutoff))
      .take(10);
    let unfinished = stale.length === 10;
    for (const room of stale) {
      const songs = await ctx.db
        .query("songs")
        .withIndex("by_room_state_order", (q) => q.eq("roomId", room._id))
        .take(300);
      for (const song of songs) await ctx.db.delete("songs", song._id);
      if (songs.length < 300) await ctx.db.delete("rooms", room._id);
      else unfinished = true;
    }
    if (unfinished) await ctx.scheduler.runAfter(0, internal.rooms.sweep, {});
    return null;
  },
});
