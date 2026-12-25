/**
 * Takes up to two microphones, adds the room's effects and plays the result through this
 * computer's speakers, mixed in with whatever the YouTube player is playing.
 *
 *   mic 1 ─ trim ─┐
 *                 ├─ rumble filter ─ bass ─ treble ─ voice level ─┬─ dry ────────────┐
 *   mic 2 ─ trim ─┘                                               ├─ reverb ─────────┼─ soft clip ─ speakers
 *                                                                 └─ echo (repeats) ─┘
 *
 * For singing scores, a pitch detector listens to each mic ahead of its trim. It's a side
 * branch that never reaches the speakers.
 *
 * Everything on the dry path is free of added delay: no compressor (Chrome's looks ahead
 * 6 ms) and no oversampling. What's left is the delay of the audio hardware itself, which
 * `latencyMs()` reports.
 */

import { PitchTap } from "./pitch";
import type { PitchFrame } from "./tape";

export type MixSettings = {
  micVolume: number; // 0..100
  mic1: number; // 0..100
  mic2: number; // 0..100
  reverb: number; // 0..100
  echo: number; // 0..100
  echoTime: number; // ms
  bass: number; // dB
  treble: number; // dB
};

export type MicSlot = 0 | 1;

export type InputDevice = { deviceId: string; label: string };

type Voice = {
  deviceId: string;
  stream: MediaStream;
  source: MediaStreamAudioSourceNode;
  trim: GainNode;
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
  pitch: PitchTap | null;
};

type Graph = {
  ctx: AudioContext;
  bus: GainNode;
  bass: BiquadFilterNode;
  treble: BiquadFilterNode;
  voiceLevel: GainNode;
  reverbSend: GainNode;
  echoSend: GainNode;
  echoDelay: DelayNode;
  echoFeedback: GainNode;
};

const SMOOTHING = 0.03; // seconds; long enough to avoid zipper noise, short enough to feel instant

/** Slider position to gain, with unity at `unityAt` and a curve that suits the ear. */
function toGain(value: number, unityAt: number): number {
  const x = Math.max(0, value) / unityAt;
  return x * x;
}

function softClipCurve(): Float32Array<ArrayBuffer> {
  const knee = 0.6;
  const curve = new Float32Array(4097);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    const magnitude = Math.abs(x);
    const shaped =
      magnitude <= knee
        ? magnitude
        : knee + (1 - knee) * Math.tanh((magnitude - knee) / (1 - knee));
    curve[i] = Math.sign(x) * shaped;
  }
  return curve;
}

/** A synthetic room: stereo noise that dies away, darker as it fades. */
function roomImpulse(ctx: AudioContext): AudioBuffer {
  const seconds = 2.4;
  const length = Math.floor(ctx.sampleRate * seconds);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    let previous = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const noise = Math.random() * 2 - 1;
      // One-pole low-pass whose cutoff falls over time, so the tail loses its brightness.
      const smoothing = 0.25 + 0.6 * t;
      previous = previous * smoothing + noise * (1 - smoothing);
      data[i] = previous * Math.pow(1 - t, 3.2);
    }
  }
  return impulse;
}

export class MicEngine {
  private graph: Graph | null = null;
  private voices: [Voice | null, Voice | null] = [null, null];
  private mix: MixSettings | null = null;
  private muted = false;
  private listening = false;
  /** Opening a mic takes a moment. Changes wait their turn so none overtakes another. */
  private queue: Promise<unknown> = Promise.resolve();

  private lost: ((slot: MicSlot) => void) | null = null;

  /** Says when a live mic goes away by itself: unplugged, or its receiver lost power. */
  onLost(listener: ((slot: MicSlot) => void) | null): void {
    this.lost = listener;
  }

  private inTurn<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.catch(() => {});
    return result;
  }

  /** Builds the audio graph. Browsers only allow this from a click or key press. */
  start(): Promise<void> {
    return this.inTurn(async () => {
      if (!this.graph) this.graph = this.build();
      if (this.graph.ctx.state !== "running") await this.graph.ctx.resume();
      if (this.mix) this.applyMix(this.mix, this.muted);
    });
  }

  /** Restarts sound the browser stopped, for example while the computer slept. */
  wake(): void {
    const ctx = this.graph?.ctx;
    if (ctx && ctx.state !== "running" && ctx.state !== "closed") void ctx.resume().catch(() => {});
  }

  private build(): Graph {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    ctx.addEventListener("statechange", () => this.wake());

    const bus = ctx.createGain();
    const rumble = ctx.createBiquadFilter();
    rumble.type = "highpass";
    rumble.frequency.value = 90;
    const bass = ctx.createBiquadFilter();
    bass.type = "lowshelf";
    bass.frequency.value = 220;
    const treble = ctx.createBiquadFilter();
    treble.type = "highshelf";
    treble.frequency.value = 4200;
    const voiceLevel = ctx.createGain();

    const output = ctx.createWaveShaper();
    output.curve = softClipCurve();
    output.connect(ctx.destination);

    bus.connect(rumble).connect(bass).connect(treble).connect(voiceLevel);
    voiceLevel.connect(output);

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0;
    const preDelay = ctx.createDelay(0.1);
    preDelay.delayTime.value = 0.02;
    const reverb = ctx.createConvolver();
    reverb.buffer = roomImpulse(ctx);
    voiceLevel.connect(reverbSend).connect(preDelay).connect(reverb).connect(output);

    const echoSend = ctx.createGain();
    echoSend.gain.value = 0;
    const echoDelay = ctx.createDelay(1);
    const echoTone = ctx.createBiquadFilter();
    echoTone.type = "lowpass";
    echoTone.frequency.value = 3200;
    const echoFeedback = ctx.createGain();
    echoFeedback.gain.value = 0;
    voiceLevel.connect(echoSend).connect(echoDelay).connect(output);
    // Each repeat goes back round through a low-pass, so the echoes get duller as they fade.
    echoDelay.connect(echoTone).connect(echoFeedback).connect(echoDelay);

    return { ctx, bus, bass, treble, voiceLevel, reverbSend, echoSend, echoDelay, echoFeedback };
  }

  /**
   * Lists microphones. Their names are only available once the person has allowed
   * microphone access, so the first call passes `ask` to request it.
   */
  async listInputs(options: { ask?: boolean } = {}): Promise<InputDevice[]> {
    if (options.ask) {
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of probe.getTracks()) track.stop();
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    return (
      devices
        // Chrome also lists "default" and "communications", which stand for one of the others
        // and quietly become a different mic when it's unplugged.
        .filter(
          (device) =>
            device.kind === "audioinput" &&
            device.deviceId !== "default" &&
            device.deviceId !== "communications",
        )
        .map((device, index) => ({
          deviceId: device.deviceId,
          label: device.label || `Microphone ${index + 1}`,
        }))
    );
  }

  /** Connects a microphone to a slot, or clears the slot when `deviceId` is null. */
  setInput(slot: MicSlot, deviceId: string | null): Promise<void> {
    return this.inTurn(() => this.connect(slot, deviceId));
  }

  private async connect(slot: MicSlot, deviceId: string | null): Promise<void> {
    const graph = this.graph;
    if (!graph) throw new Error("Turn the mics on first.");

    const current = this.voices[slot];
    const live = current?.stream.getAudioTracks()[0]?.readyState === "live";
    if (current && live && current.deviceId === deviceId) return;
    if (current) this.release(slot);
    if (deviceId === null) return;

    // Voice-call processing ruins singing: echo cancellation fights the backing track,
    // noise suppression eats held notes, and auto gain pumps. All three add delay too.
    const audio: MediaTrackConstraints & { latency?: ConstrainDouble } = {
      deviceId: { exact: deviceId },
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 1 },
      latency: { ideal: 0 },
    };
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    // Fires when the mic goes away, not when we stop it ourselves.
    stream.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (this.voices[slot]?.stream !== stream) return;
      this.release(slot);
      this.lost?.(slot);
    });

    const source = graph.ctx.createMediaStreamSource(stream);
    const trim = graph.ctx.createGain();
    const analyser = graph.ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(trim);
    trim.connect(analyser);
    trim.connect(graph.bus);
    const voice: Voice = {
      deviceId,
      stream,
      source,
      trim,
      analyser,
      samples: new Float32Array(analyser.fftSize),
      pitch: null,
    };
    this.voices[slot] = voice;
    if (this.mix) this.applyMix(this.mix, this.muted);
    if (this.listening) void this.listen(voice);
  }

  /** Turns pitch detection on or off for every mic, now and as they connect. */
  setListening(on: boolean): void {
    this.listening = on;
    for (const voice of this.voices) {
      if (!voice) continue;
      if (on) void this.listen(voice);
      else {
        voice.pitch?.close();
        voice.pitch = null;
      }
    }
  }

  /** Not awaited by `connect`: the mic works without this, and shouldn't wait for it. */
  private async listen(voice: Voice): Promise<void> {
    const ctx = this.graph?.ctx;
    if (!ctx || voice.pitch) return;
    try {
      const tap = await PitchTap.open(ctx, voice.source);
      // The mic may have gone, or scores been turned off or on again, while this loaded.
      if (this.listening && this.voices.includes(voice) && !voice.pitch) voice.pitch = tap;
      else tap.close();
    } catch (error) {
      console.warn("Singing scores are off for this mic.", error);
    }
  }

  /** The notes a mic has heard since this was last called. */
  readPitch(slot: MicSlot): PitchFrame[] {
    return this.voices[slot]?.pitch?.read() ?? [];
  }

  private release(slot: MicSlot): void {
    const voice = this.voices[slot];
    if (!voice) return;
    this.voices[slot] = null;
    voice.pitch?.close();
    voice.source.disconnect();
    voice.trim.disconnect();
    for (const track of voice.stream.getTracks()) track.stop();
  }

  applyMix(mix: MixSettings, muted: boolean): void {
    this.mix = mix;
    this.muted = muted;
    const graph = this.graph;
    if (!graph) return;
    const now = graph.ctx.currentTime;
    const set = (param: AudioParam, value: number) => param.setTargetAtTime(value, now, SMOOTHING);

    const trims = [mix.mic1, mix.mic2];
    this.voices.forEach((voice, slot) => {
      if (voice) set(voice.trim.gain, toGain(trims[slot] ?? 0, 80));
    });
    // Muting here cuts the voice at once and lets the reverb and echo already ringing fade.
    set(graph.voiceLevel.gain, muted ? 0 : toGain(mix.micVolume, 70));
    set(graph.bass.gain, mix.bass);
    set(graph.treble.gain, mix.treble);

    const reverb = Math.max(0, mix.reverb) / 100;
    const echo = Math.max(0, mix.echo) / 100;
    set(graph.reverbSend.gain, Math.pow(reverb, 1.5) * 0.9);
    set(graph.echoSend.gain, Math.pow(echo, 1.5) * 0.8);
    set(graph.echoFeedback.gain, echo === 0 ? 0 : 0.25 + 0.3 * echo);
    set(graph.echoDelay.delayTime, Math.min(1, Math.max(0.04, mix.echoTime / 1000)));
  }

  /** Peak level of a mic right now, 0 to 1. Cheap enough to call every frame. */
  level(slot: MicSlot): number {
    const voice = this.voices[slot];
    if (!voice) return 0;
    voice.analyser.getFloatTimeDomainData(voice.samples);
    let peak = 0;
    for (const sample of voice.samples) {
      const magnitude = Math.abs(sample);
      if (magnitude > peak) peak = magnitude;
    }
    return Math.min(1, peak);
  }

  /**
   * The delay between singing and hearing it that the browser knows about: the mic's
   * input buffer plus the output buffer. Speakers, TVs and wireless links add their own
   * on top, which nothing here can measure.
   */
  latencyMs(): number | null {
    const graph = this.graph;
    if (!graph) return null;
    let input = 0;
    for (const voice of this.voices) {
      const settings: (MediaTrackSettings & { latency?: number }) | undefined = voice?.stream
        .getAudioTracks()[0]
        ?.getSettings();
      if (settings?.latency) input = Math.max(input, settings.latency);
    }
    const output = (graph.ctx.baseLatency || 0) + (graph.ctx.outputLatency || 0);
    return Math.round((input + output) * 1000);
  }

  stop(): Promise<void> {
    return this.inTurn(async () => {
      this.release(0);
      this.release(1);
      const graph = this.graph;
      this.graph = null;
      if (graph && graph.ctx.state !== "closed") await graph.ctx.close();
    });
  }
}
