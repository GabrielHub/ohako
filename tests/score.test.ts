import { expect, test } from "vite-plus/test";
import { noteName, Performance, praise } from "../src/audio/score";
import { Singing } from "../src/audio/singing";
import { FRAME_MARK, readTape, type PitchFrame } from "../src/audio/tape";

const SECONDS = 128 / 12000;

/** Sings a line of notes, each `length` seconds long with a breath after it. */
function sing(notes: number[], length: number, shape: (t: number) => number = () => 0) {
  const performance = new Performance();
  let index = 0;
  for (const note of notes) {
    for (let t = 0; t < length; t += SECONDS) {
      performance.add({ index: ++index, note: note + shape(t), level: -20, seconds: SECONDS });
    }
    for (let t = 0; t < 0.2; t += SECONDS) {
      performance.add({ index: ++index, note: null, level: -60, seconds: SECONDS });
    }
  }
  return performance.score();
}

const TUNE = [60, 62, 64, 65, 67, 69, 71, 72, 74, 72, 67, 60];
const wobbly = (t: number) => 0.6 * Math.sin(t * 5);

test("clean, steady singing scores near the top", () => {
  expect(sing(TUNE, 1)?.total).toBeGreaterThanOrEqual(95);
});

test("vibrato isn't held against anyone", () => {
  const score = sing(TUNE, 1, (t) => 0.5 * Math.sin(2 * Math.PI * 5.5 * t));
  expect(score?.steadiness).toBeGreaterThan(0.85);
  expect(score?.total).toBeGreaterThanOrEqual(93);
});

test("singing between the notes or wandering scores lower, but never below 60", () => {
  const clean = sing(TUNE, 1)?.total ?? 0;
  const between = sing(
    TUNE.map((n) => n + 0.4),
    1,
  );
  const wandering = sing(TUNE, 1, wobbly);
  expect(between?.tuning).toBe(0);
  expect(wandering?.steadiness).toBeLessThan(0.5);
  for (const score of [between, wandering]) {
    expect(score?.total).toBeGreaterThanOrEqual(60);
    expect(score?.total).toBeLessThan(clean - 5);
    expect(score && praise(score)).toBeTruthy();
  }
});

test("a few words into the mic don't get a score", () => {
  expect(sing([60, 62, 64], 1)).toBeNull();
  // Plenty of sound, but in scraps too short to be notes.
  expect(sing(Array<number>(200).fill(60), 0.08)).toBeNull();
});

test("reports the range sung", () => {
  const score = sing(TUNE, 1);
  expect([score?.lowest, score?.highest].map((n) => noteName(n ?? 0))).toEqual(["C4", "D5"]);
});

test("reads each frame off the tape once", () => {
  const tape = new Float32Array(1024);
  tape.set([FRAME_MARK + 7, 69.5, -20, SECONDS], 0);
  tape.set([FRAME_MARK + 8, 0, -70, SECONDS], 512);
  const frames = readTape(tape, 0);
  expect(frames.map((f) => [f.index, f.note, f.level])).toEqual([
    [7, 69.5, -20],
    [8, null, -70],
  ]);
  expect(readTape(tape, 7).map((f) => f.index)).toEqual([8]);
  expect(readTape(tape, 8)).toEqual([]);
});

test("one singer heard by both mics is scored on the louder one only", () => {
  const batch = (level: number): PitchFrame[] =>
    Array.from({ length: 1500 }, (_, i) => ({
      index: i + 1,
      note: i % 100 < 80 ? 60 + (Math.floor(i / 100) % 5) : null,
      level,
      seconds: SECONDS,
    }));
  const singing = new Singing({ readPitch: (slot) => batch(slot === 0 ? -20 : -35) });
  singing.count(true);
  singing.begin();
  singing.poll();
  expect(singing.scores().map((s) => s.slot)).toEqual([0]);
});

test("only counts while the song is playing", () => {
  let index = 0;
  const readPitch = (slot: 0 | 1): PitchFrame[] =>
    slot === 1
      ? []
      : Array.from({ length: 1500 }, () => ({
          index: ++index,
          note: 60,
          level: -20,
          seconds: SECONDS,
        }));
  const singing = new Singing({ readPitch });
  singing.begin();
  singing.poll();
  expect(singing.scores()).toEqual([]);
  expect(singing.recent(0).length).toBeGreaterThan(0);
  singing.count(true);
  singing.poll();
  expect(singing.scores()).toHaveLength(1);
});
