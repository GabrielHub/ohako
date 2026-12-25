import wasmUrl from "./pitch.wasm?url";
import workletUrl from "./pitch-worklet.ts?worker&url";
import { readTape, type PitchFrame } from "./tape";

/** How much of the tape is kept for reading: a third of a second. */
const TAPE_LENGTH = 16384;

const loading = new WeakMap<BaseAudioContext, Promise<WebAssembly.Module>>();

/** Fetches the detector and hands its code to the audio thread, once per audio context. */
function load(ctx: BaseAudioContext): Promise<WebAssembly.Module> {
  let module = loading.get(ctx);
  if (!module) {
    module = (async () => {
      const [bytes] = await Promise.all([
        fetch(wasmUrl).then((response) => response.arrayBuffer()),
        ctx.audioWorklet.addModule(workletUrl),
      ]);
      return WebAssembly.compile(bytes);
    })();
    loading.set(ctx, module);
    // A failed download can be tried again by reconnecting the mic.
    module.catch(() => loading.delete(ctx));
  }
  return module;
}

/** Listens to a mic beside the path to the speakers, so it adds no delay to the voice. */
export class PitchTap {
  private readonly source: AudioNode;
  private readonly detector: AudioWorkletNode;
  private readonly analyser: AnalyserNode;
  private readonly tape = new Float32Array(TAPE_LENGTH);
  private last = 0;

  static async open(ctx: AudioContext, source: AudioNode): Promise<PitchTap> {
    return new PitchTap(ctx, source, await load(ctx));
  }

  private constructor(ctx: AudioContext, source: AudioNode, module: WebAssembly.Module) {
    this.source = source;
    this.detector = new AudioWorkletNode(ctx, "ohako-pitch", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: "explicit",
      processorOptions: { module },
    });
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = TAPE_LENGTH;
    source.connect(this.detector).connect(this.analyser);
  }

  /** Frames since the last call. Ones older than a third of a second are gone. */
  read(): PitchFrame[] {
    this.analyser.getFloatTimeDomainData(this.tape);
    const frames = readTape(this.tape, this.last);
    this.last = frames.at(-1)?.index ?? this.last;
    return frames;
  }

  close(): void {
    this.source.disconnect(this.detector);
    this.detector.disconnect();
    this.detector.port.postMessage("stop");
  }
}
