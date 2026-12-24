import { convexTest, type TestConvex } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob(["../convex/**/*.{ts,js}", "!../convex/**/*.d.ts"]);

let t: TestConvex<typeof schema>;
let code: string;
let videos = 0;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-23T20:00:00Z"));
  t = convexTest(schema, modules);
  code = await t.mutation(api.rooms.create, {});
});
afterEach(() => vi.useRealTimers());

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms);

async function room() {
  const found = await t.query(api.rooms.get, { code });
  if (!found) throw new Error("no room");
  return found;
}

async function add(singer: string, title: string) {
  wait(1000);
  const videoId = String(++videos).padStart(11, "0");
  return await t.mutation(api.songs.add, { code, videoId, title, channel: "", singer });
}

async function queue() {
  return await t.query(api.songs.list, { roomId: (await room())._id });
}

async function titles() {
  const { current, upNext } = await queue();
  // The stored count has to agree with the table after every change.
  expect((await room()).queued).toBe(upNext.length);
  return [current?.title ?? null, ...upNext.map((song) => song.title)];
}

async function advance(fromId: Id<"songs">, outcome: "done" | "skipped" | "failed" = "done") {
  wait(5000);
  await t.mutation(api.playback.advance, { code, fromId, outcome });
}

async function finishCurrent(outcome: "done" | "skipped" | "failed" = "done") {
  const { currentId } = await room();
  if (!currentId) throw new Error("nothing playing");
  await advance(currentId, outcome);
  return currentId;
}

describe("taking turns", () => {
  test("a keen singer doesn't hold up everyone else", async () => {
    for (const n of [1, 2, 3, 4]) await add("Mei", `Mei ${n}`);
    await add("Jun", "Jun 1");
    await add("Ana", "Ana 1");
    await add("Jun", "Jun 2");
    expect(await titles()).toEqual(["Mei 1", "Jun 1", "Ana 1", "Mei 2", "Jun 2", "Mei 3", "Mei 4"]);
  });

  test("someone who has just sung goes behind people still waiting", async () => {
    await add("Mei", "Mei 1");
    await add("Jun", "Jun 1");
    await add("Ana", "Ana 1");
    await finishCurrent();
    await add(" mei ", "Mei 2");
    await add("Kai", "Kai 1");
    expect(await titles()).toEqual(["Jun 1", "Ana 1", "Kai 1", "Mei 2"]);
  });

  test("a latecomer joins the round being sung, not the start of the night", async () => {
    await add("Mei", "Mei 1");
    await add("Jun", "Jun 1");
    await add("Mei", "Mei 2");
    await add("Jun", "Jun 2");
    await finishCurrent();
    await finishCurrent(); // Mei 2 is on
    await add("Kai", "Kai 1");
    expect(await titles()).toEqual(["Mei 2", "Jun 2", "Kai 1"]);
  });

  test("turned off, songs play in the order they were added", async () => {
    await t.mutation(api.songs.setTakeTurns, { code, on: false });
    for (const title of ["Mei 1", "Mei 2", "Mei 3"]) await add("Mei", title);
    await add("Jun", "Jun 1");
    expect(await titles()).toEqual(["Mei 1", "Mei 2", "Mei 3", "Jun 1"]);

    await t.mutation(api.songs.setTakeTurns, { code, on: true });
    expect(await titles()).toEqual(["Mei 1", "Jun 1", "Mei 2", "Mei 3"]);

    await t.mutation(api.songs.setTakeTurns, { code, on: false });
    await add("Ana", "Ana 1");
    expect(await titles()).toEqual(["Mei 1", "Jun 1", "Mei 2", "Mei 3", "Ana 1"]);
  });

  test("sing next still jumps the queue", async () => {
    await add("Mei", "Mei 1");
    await add("Jun", "Jun 1");
    await add("Jun", "Jun 2");
    const birthday = await add("Ana", "Ana 1");
    await t.mutation(api.songs.singNext, { songId: birthday });
    expect(await titles()).toEqual(["Mei 1", "Ana 1", "Jun 1", "Jun 2"]);
  });

  test("cutting the outro still counts as a turn, giving up early doesn't", async () => {
    for (const [position, expected] of [
      [200, ["Jun 1", "Kai 1", "Mei 2"]],
      [20, ["Jun 1", "Mei 2", "Kai 1"]],
    ] as const) {
      code = await t.mutation(api.rooms.create, {});
      const first = await add("Mei", "Mei 1");
      await add("Jun", "Jun 1");
      await t.mutation(api.playback.begin, { code, songId: first });
      await t.mutation(api.playback.reportProgress, {
        code,
        songId: first,
        position,
        duration: 220,
      });
      await advance(first, "skipped");
      await add("Mei", "Mei 2");
      await add("Kai", "Kai 1");
      expect(await titles()).toEqual(expected);
    }
  });

  test("a song skipped early gives its turn to the singer's next one", async () => {
    const wrong = await add("Mei", "Mei 1");
    for (const title of ["Jun 1", "Kai 1", "Jun 2", "Kai 2"]) {
      await add(title.slice(0, 3), title);
    }
    await add("Mei", "Mei 2");
    await advance(wrong, "skipped");
    expect(await titles()).toEqual(["Jun 1", "Kai 1", "Mei 2", "Jun 2", "Kai 2"]);
  });

  test("skipping early leaves a song that was moved to the front there", async () => {
    const first = await add("Mei", "Mei 1");
    const second = await add("Mei", "Mei 2");
    await add("Jun", "Jun 1");
    await t.mutation(api.songs.singNext, { songId: second });
    await advance(first, "skipped");
    expect(await titles()).toEqual(["Mei 2", "Jun 1"]);
  });

  test("swapping a song doesn't cost its singer a turn", async () => {
    await add("Kai", "Kai 1");
    await add("Jun", "Jun 1");
    await add("Jun", "Jun 2");
    const wrong = await add("Mei", "Mei A");
    await add("Mei", "Mei B");
    await t.mutation(api.songs.remove, { songId: wrong });
    await add("Mei", "Mei C");
    await add("Ana", "Ana 1");
    expect(await titles()).toEqual(["Kai 1", "Jun 1", "Mei B", "Ana 1", "Jun 2", "Mei C"]);
  });

  test("replaying a song from early on doesn't wind the rounds back", async () => {
    const early = await add("Ana", "Ana 1");
    await advance(early, "skipped");
    for (const round of [1, 2, 3]) {
      await add("Mei", `Mei ${round}`);
      await add("Jun", `Jun ${round}`);
      await finishCurrent();
      await finishCurrent();
    }
    await t.mutation(api.songs.putBack, { songId: early });
    await add("Mei", "Mei 4");
    await add("Jun", "Jun 4");
    for (const n of [1, 2, 3]) await add("Kai", `Kai ${n}`);
    expect(await titles()).toEqual(["Ana 1", "Kai 1", "Mei 4", "Jun 4", "Kai 2", "Kai 3"]);
  });

  test("a video that won't play keeps its singer's place, once", async () => {
    await add("Mei", "Mei 1");
    await add("Jun", "Blocked");
    await add("Ana", "Ana 1");
    await add("Kai", "Kai 1");
    await finishCurrent();
    await finishCurrent("failed");
    await add("Jun", "Jun again");
    expect(await titles()).toEqual(["Ana 1", "Jun again", "Kai 1"]);
    expect((await queue()).failed).toEqual([]);
    await add("Jun", "Jun 2");
    expect(await titles()).toEqual(["Ana 1", "Jun again", "Kai 1", "Jun 2"]);
  });
});

describe("the handover", () => {
  test("a song waits until it's begun", async () => {
    const first = await add("Mei", "Mei 1");
    expect((await room()).status).toBe("ready");
    await t.mutation(api.playback.setPaused, { code, songId: first, paused: true });
    await t.mutation(api.playback.startOver, { code, songId: first });
    expect(await room()).toMatchObject({ status: "ready", restartCount: 0 });

    await t.mutation(api.playback.begin, { code, songId: first });
    expect((await room()).status).toBe("playing");

    const second = await add("Jun", "Jun 1");
    await finishCurrent();
    expect(await room()).toMatchObject({ status: "ready", currentId: second });
    await t.mutation(api.playback.begin, { code, songId: first });
    expect((await room()).status).toBe("ready");
  });
});

describe("late and repeated taps", () => {
  test("two people skipping one song don't skip the next singer", async () => {
    const first = await add("Mei", "Mei 1");
    const second = await add("Jun", "Jun 1");
    await advance(first, "skipped");
    wait(800);
    await t.mutation(api.playback.advance, { code, fromId: first, outcome: "skipped" });
    await t.mutation(api.playback.advance, { code, fromId: second, outcome: "skipped" });
    expect((await room()).currentId).toBe(second);
    await advance(second, "skipped");
    expect((await room()).status).toBe("idle");
  });

  test("a confirmed skip works straight away", async () => {
    const first = await add("Mei", "Mei 1");
    const second = await add("Jun", "Jun 1");
    await advance(first, "skipped");
    wait(500);
    const skip = { code, fromId: second, outcome: "skipped" as const, confirmed: true };
    await t.mutation(api.playback.advance, skip);
    expect((await room()).status).toBe("idle");
  });

  test("a video that fails straight away still moves on", async () => {
    const first = await add("Mei", "Mei 1");
    const second = await add("Jun", "Jun 1");
    await advance(first);
    await t.mutation(api.playback.advance, { code, fromId: second, outcome: "failed" });
    expect((await room()).status).toBe("idle");
  });

  test("pause and start over only touch the song they were pressed for", async () => {
    const first = await add("Mei", "Mei 1");
    const second = await add("Jun", "Jun 1");
    await advance(first);
    await t.mutation(api.playback.begin, { code, songId: second });
    await t.mutation(api.playback.setPaused, { code, songId: first, paused: true });
    await t.mutation(api.playback.startOver, { code, songId: first });
    expect(await room()).toMatchObject({ status: "playing", restartCount: 0 });
    await t.mutation(api.playback.setPaused, { code, songId: second, paused: true });
    expect((await room()).status).toBe("paused");
  });
});

describe("sung tonight", () => {
  const history = async () =>
    (await t.query(api.songs.history, { roomId: (await room())._id })).map((song) => song.title);

  test("lists sung and skipped songs, latest first", async () => {
    await add("Mei", "Mei 1");
    await add("Jun", "Jun 1");
    await add("Ana", "Ana 1");
    await finishCurrent();
    await finishCurrent("skipped");
    await finishCurrent("failed");
    expect(await history()).toEqual(["Jun 1", "Mei 1"]);
  });

  test("a skipped song goes back to the front", async () => {
    await add("Mei", "Mei 1");
    await add("Jun", "Jun 1");
    await add("Ana", "Ana 1");
    const skipped = await finishCurrent("skipped");
    await t.mutation(api.songs.putBack, { songId: skipped });
    await t.mutation(api.songs.putBack, { songId: skipped });
    expect(await titles()).toEqual(["Jun 1", "Mei 1", "Ana 1"]);
    expect(await history()).toEqual([]);
  });

  test("a skipped song starts again when the room is idle", async () => {
    await add("Mei", "Mei 1");
    const skipped = await finishCurrent("skipped");
    await t.mutation(api.songs.putBack, { songId: skipped });
    expect(await titles()).toEqual(["Mei 1"]);
    expect(await room()).toMatchObject({ status: "ready", currentId: skipped });
  });
});

test("the latest screen to open the room is its host", async () => {
  await t.mutation(api.rooms.claimHost, { code, hostId: "laptop" });
  await t.mutation(api.rooms.setMicCount, { code, count: 2 });
  await t.mutation(api.rooms.claimHost, { code, hostId: "tv" });
  expect(await room()).toMatchObject({ hostId: "tv", micCount: 0 });
});
