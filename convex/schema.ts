import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/** The mic sound everyone in the room shares. The host screen turns these numbers into audio. */
export const mixValidator = v.object({
  preset: v.string(),
  micVolume: v.number(), // 0..100, both mics together
  mic1: v.number(), // 0..100
  mic2: v.number(), // 0..100
  reverb: v.number(), // 0..100
  echo: v.number(), // 0..100
  echoTime: v.number(), // milliseconds between repeats
  bass: v.number(), // -12..12 dB
  treble: v.number(), // -12..12 dB
});

export const songStateValidator = v.union(
  v.literal("queued"),
  v.literal("playing"),
  v.literal("done"),
  v.literal("skipped"),
  v.literal("failed"),
);

export default defineSchema({
  rooms: defineTable({
    code: v.string(),
    status: v.union(v.literal("idle"), v.literal("playing"), v.literal("paused")),
    currentId: v.optional(v.id("songs")),
    /** Bumped by "start over"; the host screen rewinds when it changes. */
    restartCount: v.number(),
    musicVolume: v.number(), // 0..100
    mix: mixValidator,
    /** How many mics are live on the host screen, so phones can say when they're off. */
    micCount: v.number(),
    /** Songs waiting, kept in step with the songs table by the mutations that change it. */
    queued: v.number(),
    /** Where the current song was at `at` (server time, ms). Phones extrapolate from it. */
    progress: v.optional(v.object({ position: v.number(), duration: v.number(), at: v.number() })),
    /** Last time someone added or finished a song. Idle rooms are swept after a few days. */
    touchedAt: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_touchedAt", ["touchedAt"]),

  songs: defineTable({
    roomId: v.id("rooms"),
    videoId: v.string(),
    title: v.string(),
    channel: v.string(),
    durationSec: v.optional(v.number()),
    singer: v.string(),
    state: songStateValidator,
    /** Queue position: lower plays sooner. */
    order: v.number(),
  }).index("by_room_state_order", ["roomId", "state", "order"]),
});
