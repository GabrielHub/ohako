// @vitest-environment node
import { readFile } from "node:fs/promises";
import { expect, test } from "vite-plus/test";

// The Rust has its own, thorough tests. This one checks the compiled copy that ships.
test("the shipped detector hears an A, without help from outside or more memory", async () => {
  const bytes = await readFile(new URL("../src/audio/pitch.wasm", import.meta.url));
  const module = await WebAssembly.compile(bytes);
  expect(WebAssembly.Module.imports(module)).toEqual([]);
  const { memory, start, input, output, process } = (await WebAssembly.instantiate(module))
    .exports as {
    memory: WebAssembly.Memory;
    start: (rate: number) => number;
    input: () => number;
    output: () => number;
    process: (length: number) => number;
  };

  expect(start(48000)).toBeCloseTo(128 / 12000, 6);
  const before = memory.buffer.byteLength;
  const block = new Float32Array(memory.buffer, input(), 128);
  const frame = new Float32Array(memory.buffer, output(), 2);
  let frames = 0;
  for (let i = 0; i < 750; i++) {
    // Half a second of quiet, then a 440 Hz tone.
    for (let j = 0; j < 128; j++) {
      const t = (i * 128 + j) / 48000;
      block[j] = t < 0.5 ? 0 : 0.3 * Math.sin(2 * Math.PI * 440 * t);
    }
    if (process(128)) frames += 1;
  }
  expect(frames).toBe(187);
  expect(frame[0]).toBeCloseTo(69, 1);
  expect(memory.buffer.byteLength).toBe(before);
});
