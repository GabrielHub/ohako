import type { PitchFrame } from "./tape";

/**
 * Scores singing from what the mic heard and nothing else. YouTube's sound isn't available to
 * the app, so it can't know which note the song called for. What it can hear is whether each
 * note sits squarely on a semitone, whether long notes hold still, and how far the voice ranges.
 */

export type Score = {
  /** 60 to 100. Nobody goes home with a 12. */
  total: number;
  /** Each 0 to 1. `steadiness` is null when no note was long enough to judge. */
  tuning: number;
  steadiness: number | null;
  /** The lowest and highest notes sung, leaving out stray ones, as MIDI numbers. */
  lowest: number;
  highest: number;
};

/** Less singing than this isn't worth a score. */
const LEAST_SECONDS = 8;
/** Shorter sounds are slides, consonants and speech. */
const SHORTEST_NOTE = 0.15;
const LONG_NOTE = 0.5;
/** A dropout this short, as in a hard consonant, doesn't end the note. */
const BRIDGE_SECONDS = 0.04;
/** Moving this far from the note's middle, in semitones, starts a new one. Vibrato stays inside. */
const NEW_NOTE = 0.8;
/** One slow turn of vibrato. Averaging over it leaves the note underneath. */
const VIBRATO_SECONDS = 0.2;

type Note = { pitch: number; seconds: number; wobble: number | null };

/** Collects one singer's notes over a song. */
export class Performance {
  private frameSeconds = 0;
  private readonly notes: Note[] = [];
  private pitches: number[] = [];
  private center = 0;
  private lastIndex = -Infinity;

  add(frame: PitchFrame): void {
    this.frameSeconds = frame.seconds;
    const gap = (frame.index - this.lastIndex) * this.frameSeconds;
    if (frame.note === null) {
      if (gap > BRIDGE_SECONDS) this.endNote();
      return;
    }
    // Numbering starts again when a mic reconnects, which makes the gap negative.
    const apart = gap > BRIDGE_SECONDS || gap < 0;
    if (apart || Math.abs(frame.note - this.center) > NEW_NOTE) this.endNote();
    this.pitches.push(frame.note);
    // Follows the note over its first moments, then settles.
    const weight = Math.max(1 / this.pitches.length, this.frameSeconds / VIBRATO_SECONDS);
    this.center += (frame.note - this.center) * weight;
    this.lastIndex = frame.index;
  }

  private endNote(): void {
    const { pitches } = this;
    if (pitches.length === 0) return;
    this.pitches = [];
    this.center = 0;
    const seconds = pitches.length * this.frameSeconds;
    if (seconds < SHORTEST_NOTE) return;
    this.notes.push({
      pitch: median(pitches),
      seconds,
      wobble: seconds >= LONG_NOTE ? this.wobble(pitches) : null,
    });
  }

  /** How far a held note wanders, in semitones, not counting vibrato or the slide into it. */
  private wobble(pitches: number[]): number {
    const span = Math.max(1, Math.round(VIBRATO_SECONDS / this.frameSeconds));
    const edge = Math.round(0.1 / this.frameSeconds);
    const held = pitches.slice(edge, pitches.length - edge);
    const averages: number[] = [];
    let sum = 0;
    held.forEach((pitch, i) => {
      sum += pitch - (held[i - span] ?? 0);
      if (i >= span - 1) averages.push(sum / span);
    });
    const mean = averages.reduce((a, b) => a + b, 0) / averages.length;
    return Math.sqrt(averages.reduce((a, b) => a + (b - mean) ** 2, 0) / averages.length);
  }

  /** The score so far, or null when there hasn't been enough singing. */
  score(): Score | null {
    this.endNote();
    const { notes } = this;
    const seconds = notes.reduce((sum, note) => sum + note.seconds, 0);
    if (seconds < LEAST_SECONDS) return null;

    // Notes picked at random land 0.25 of a semitone from the nearest one on average, and a
    // practiced singer's about 0.1.
    const off = average(notes.map((n) => [Math.abs(n.pitch - Math.round(n.pitch)), n.seconds]));
    const tuning = between(off ?? 0.25, 0.25, 0.06);
    const wobble = average(
      notes.flatMap((n) => (n.wobble === null ? [] : [[n.wobble, n.seconds] as const])),
    );
    const steadiness = wobble === null ? null : between(wobble, 0.35, 0.05);

    const lowest = Math.round(weightedQuantile(notes, 0.03));
    const highest = Math.round(weightedQuantile(notes, 0.97));
    const range = between(highest - lowest, 0, 14);

    const quality = 0.55 * tuning + 0.3 * (steadiness ?? tuning) + 0.15 * range;
    return { total: Math.round(60 + 40 * quality), tuning, steadiness, lowest, highest };
  }
}

function median(values: number[]): number {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
}

function average(pairs: (readonly [value: number, weight: number])[]): number | null {
  const weight = pairs.reduce((sum, [, w]) => sum + w, 0);
  return weight === 0 ? null : pairs.reduce((sum, [value, w]) => sum + value * w, 0) / weight;
}

/** The pitch that this share of the singing sits below. */
function weightedQuantile(notes: Note[], share: number): number {
  const sorted = notes.toSorted((a, b) => a.pitch - b.pitch);
  let left = share * sorted.reduce((sum, note) => sum + note.seconds, 0);
  for (const note of sorted) {
    left -= note.seconds;
    if (left <= 0) return note.pitch;
  }
  return sorted.at(-1)?.pitch ?? 0;
}

/** Where a value falls between the worst and the best, 0 to 1. */
function between(value: number, worst: number, best: number): number {
  return Math.min(1, Math.max(0, (value - worst) / (best - worst)));
}

const NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

/** 69 → "A4" */
export function noteName(note: number): string {
  const nearest = Math.round(note);
  return `${NAMES[((nearest % 12) + 12) % 12]}${Math.floor(nearest / 12) - 1}`;
}

/** Something nice to say, picked from what the singer did best. */
export function praise({ total, tuning, steadiness, lowest, highest }: Score): string {
  if (total >= 95) return "Is there a record deal in the house?";
  if (highest - lowest >= 19) return "Low notes, high notes, all the notes.";
  if (steadiness !== null && steadiness >= tuning && steadiness >= 0.6)
    return "Held those long notes like a grudge.";
  if (tuning >= 0.6) return "Right on the notes.";
  if (total >= 75) return "The neighbors are humming along.";
  return "Sung with feeling, which is the point.";
}
