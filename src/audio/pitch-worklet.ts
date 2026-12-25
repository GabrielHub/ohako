/**
 * Runs the pitch detector (the Rust in `pitch/`) on the audio thread.
 *
 * A pause here is a click in the speakers, so nothing below creates an object or allocates
 * memory once sound is flowing. That rules out `postMessage`. Instead the results leave as
 * sound: the node's output is a silent tape with each frame written on it as a few samples,
 * which `readTape` reads back. It never goes near the speakers.
 */
import { FRAME_MARK } from "./tape";

// The audio thread's own globals, which TypeScript's DOM types leave out.
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions: { module: WebAssembly.Module } }) => object,
): void;

type Exports = {
  memory: WebAssembly.Memory;
  start(sampleRate: number): number;
  input(): number;
  output(): number;
  process(length: number): number;
};

class PitchProcessor extends AudioWorkletProcessor {
  private readonly detector: Exports;
  private readonly input: Float32Array;
  private readonly output: Float32Array;
  private readonly frameSeconds: number;
  private frames = 0;
  private stopped = false;

  constructor(options: { processorOptions: { module: WebAssembly.Module } }) {
    super();
    const { exports } = new WebAssembly.Instance(options.processorOptions.module);
    this.detector = exports as Exports;
    const { memory } = this.detector;
    this.frameSeconds = this.detector.start(sampleRate);
    // The detector never grows its memory, so these views stay good.
    this.input = new Float32Array(memory.buffer, this.detector.input(), 128);
    this.output = new Float32Array(memory.buffer, this.detector.output(), 2);
    this.port.onmessage = () => {
      this.stopped = true;
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    if (this.stopped) return false;
    const heard = inputs[0]?.[0];
    const tape = outputs[0]?.[0];
    // The browser makes blocks of 128. The output starts out as zeros.
    if (!heard || !tape || heard.length !== this.input.length) return true;
    this.input.set(heard);
    if (this.detector.process(heard.length)) {
      this.frames += 1;
      tape[0] = FRAME_MARK + this.frames;
      tape[1] = this.output[0] ?? 0;
      tape[2] = this.output[1] ?? 0;
      tape[3] = this.frameSeconds;
    }
    return true;
  }
}

registerProcessor("ohako-pitch", PitchProcessor);
