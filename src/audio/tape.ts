/**
 * How pitch frames travel from the audio thread to the page: written into a stretch of sound
 * that nobody hears. See pitch-worklet.ts for why.
 */

/** What a mic heard in one moment, about 90 times a second. */
export type PitchFrame = {
  /** Counts up by one, so a gap means frames were missed. */
  index: number;
  /** A MIDI note with cents as the fraction (69 is A4), or null when nobody's clearly singing. */
  note: number | null;
  /** Loudness in dB below full scale. */
  level: number;
  /** How long the frame lasts. The same for every frame from one mic. */
  seconds: number;
};

/**
 * Marks where a frame starts on the tape. Nothing else written there comes near it, and a
 * float still counts exactly from here for a day.
 */
export const FRAME_MARK = 2 ** 20;

/** Finds the frames on the tape that came after `last`, oldest first. */
export function readTape(tape: Float32Array, last: number): PitchFrame[] {
  const frames: PitchFrame[] = [];
  for (let i = 0; i + 3 < tape.length; i++) {
    const mark = tape[i] ?? 0;
    if (mark < FRAME_MARK) continue;
    const index = mark - FRAME_MARK;
    const note = tape[i + 1] ?? 0;
    if (index > last) {
      frames.push({
        index,
        note: note > 0 ? note : null,
        level: tape[i + 2] ?? 0,
        seconds: tape[i + 3] ?? 0,
      });
    }
    i += 3;
  }
  return frames;
}
