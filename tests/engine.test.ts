import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { MicEngine, type MixSettings } from "../src/audio/engine";

/** Just enough Web Audio to follow which mics are connected and how loud they are. */
class FakeNode {
  outputs = new Set<FakeNode>();
  gain = param();
  frequency = param();
  delayTime = param();
  fftSize = 0;
  connect(to: FakeNode) {
    this.outputs.add(to);
    return to;
  }
  disconnect() {
    this.outputs.clear();
  }
}
const param = () => ({
  value: 1,
  setTargetAtTime(value: number) {
    this.value = value;
  },
});

class FakeContext extends EventTarget {
  state = "running";
  currentTime = 0;
  sampleRate = 100;
  destination = new FakeNode();
  createGain = () => new FakeNode();
  createDelay = () => new FakeNode();
  createBiquadFilter = () => new FakeNode();
  createWaveShaper = () => new FakeNode();
  createConvolver = () => new FakeNode();
  createAnalyser = () => new FakeNode();
  createMediaStreamSource = () => new FakeNode();
  createBuffer = (_: number, length: number) => ({
    getChannelData: () => new Float32Array(length),
  });
  resume = async () => {
    this.state = "running";
  };
  close = async () => {
    this.state = "closed";
  };
}

class FakeTrack extends EventTarget {
  readyState = "live";
  readonly deviceId: string;
  constructor(deviceId: string) {
    super();
    this.deviceId = deviceId;
  }
  stop() {
    this.readyState = "ended";
  }
  unplug() {
    this.readyState = "ended";
    this.dispatchEvent(new Event("ended"));
  }
}

let tracks: FakeTrack[];
let opening: (() => void)[];
let context: FakeContext;
const live = () => tracks.filter((t) => t.readyState === "live").map((t) => t.deviceId);
const settle = () => new Promise((resolve) => setTimeout(resolve));

const MIX: MixSettings = {
  micVolume: 70,
  mic1: 80,
  mic2: 80,
  reverb: 30,
  echo: 45,
  echoTime: 240,
  bass: 0,
  treble: 2,
};

beforeEach(() => {
  tracks = [];
  opening = [];
  context = new FakeContext();
  vi.stubGlobal("AudioContext", function AudioContext() {
    return context;
  });
  const getUserMedia = async ({ audio }: { audio: { deviceId: { exact: string } } }) => {
    await new Promise<void>((resolve) => opening.push(resolve));
    const track = new FakeTrack(audio.deviceId.exact);
    tracks.push(track);
    return { getTracks: () => [track], getAudioTracks: () => [track] };
  };
  const enumerateDevices = async () =>
    ["default", "communications", "usb"].map((deviceId) => ({
      kind: "audioinput",
      deviceId,
      label: deviceId,
    }));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia, enumerateDevices } });
});
afterEach(() => vi.unstubAllGlobals());

/** Lets every mic that's waiting to open do so, in turn. */
async function openAll() {
  await settle();
  while (opening.length > 0) {
    opening.shift()?.();
    await settle();
  }
}

test("switching mics quickly leaves only the last one live", async () => {
  const engine = new MicEngine();
  await engine.start();
  const both = [engine.setInput(0, "laptop"), engine.setInput(0, "usb")];
  await openAll();
  await Promise.all(both);
  expect(live()).toEqual(["usb"]);
});

test("turning off while a mic is opening doesn't leave it live", async () => {
  const engine = new MicEngine();
  await engine.start();
  const opened = engine.setInput(0, "usb");
  const stopped = engine.stop();
  await openAll();
  await Promise.all([opened, stopped]);
  expect(live()).toEqual([]);
});

test("reports a mic that's pulled out, and can open it again", async () => {
  const engine = new MicEngine();
  const lost = vi.fn();
  engine.onLost(lost);
  await engine.start();
  void engine.setInput(1, "usb");
  await openAll();
  tracks[0]?.unplug();
  expect(lost).toHaveBeenCalledExactlyOnceWith(1);
  void engine.setInput(1, "usb");
  await openAll();
  expect(live()).toEqual(["usb"]);
});

test("a mic that fails to open doesn't jam the ones after it", async () => {
  const engine = new MicEngine();
  await expect(engine.setInput(0, "usb")).rejects.toThrow("Turn the mics on first.");
  await engine.start();
  void engine.setInput(0, "usb");
  await openAll();
  expect(live()).toEqual(["usb"]);
});

test("muting silences the voice and unmuting restores it", async () => {
  const gains: FakeNode[] = [];
  const engine = new MicEngine();
  vi.spyOn(FakeNode.prototype, "connect").mockImplementation(function (this: FakeNode, to) {
    gains.push(this);
    return to;
  });
  await engine.start();
  // At these settings the voice level is the one gain that sits at exactly 1 when open.
  engine.applyMix({ ...MIX, reverb: 0, echo: 0 }, false);
  const open = new Set(gains.filter((node) => node.gain.value === 1));
  engine.applyMix({ ...MIX, reverb: 0, echo: 0 }, true);
  const silenced = [...open].filter((node) => node.gain.value === 0);
  expect(silenced).toHaveLength(1);
  engine.applyMix({ ...MIX, reverb: 0, echo: 0 }, false);
  expect(silenced[0]?.gain.value).toBe(1);
  vi.restoreAllMocks();
});

test("starts sound again after the browser stops it", async () => {
  const engine = new MicEngine();
  await engine.start();
  context.state = "suspended";
  context.dispatchEvent(new Event("statechange"));
  await settle();
  expect(context.state).toBe("running");
});

test("lists real mics only", async () => {
  const inputs = await new MicEngine().listInputs();
  expect(inputs.map((d) => d.deviceId)).toEqual(["usb"]);
});
