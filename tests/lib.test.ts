import { expect, test } from "vite-plus/test";
import { ordinal, resumePosition } from "../src/lib/room";
import { parseVideoId } from "../src/lib/youtube";

test("resumes from this computer's note only when the room agrees", () => {
  expect(resumePosition(42, 30)).toBe(42);
  expect(resumePosition(null, 30)).toBe(30);
  expect(resumePosition(42, undefined)).toBe(42);
  expect(resumePosition(null, undefined)).toBe(0);
  expect(resumePosition(30, 150)).toBe(150); // another screen played on
  expect(resumePosition(150, 0)).toBe(0); // someone started it over
});

test("ordinals", () => {
  const said = [1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal);
  expect(said.join(" ")).toBe("1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 101st 111th");
});

test("finds the video in the links people paste", () => {
  const id = "M7lc1UVf-VE";
  for (const link of [
    `https://www.youtube.com/watch?v=${id}&t=30s`,
    `youtu.be/${id}?si=abc`,
    `https://m.youtube.com/shorts/${id}`,
    `https://music.youtube.com/watch?v=${id}`,
  ]) {
    expect(parseVideoId(link)).toBe(id);
  }
  expect(parseVideoId("dancing queen")).toBeNull();
  expect(parseVideoId("https://example.com/watch?v=M7lc1UVf-VE")).toBeNull();
});
