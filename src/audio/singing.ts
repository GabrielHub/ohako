import type { MicEngine, MicSlot } from "./engine";
import { Performance, type Score } from "./score";
import type { PitchFrame } from "./tape";

export const MIC_SLOTS = [0, 1] as const;

export type MicScore = { slot: MicSlot; score: Score };

/** How much singing the pitch ribbon can look back on. */
export const HISTORY_SECONDS = 6;

/** The same note this much louder on the other mic is the other singer, heard from here. */
const CROSSTALK_DB = 9;

/** Follows both mics: keeps the last few seconds for the ribbon and scores the song. */
export class Singing {
  private readonly engine: Pick<MicEngine, "readPitch">;
  private readonly history: [PitchFrame[], PitchFrame[]] = [[], []];
  private performances: [Performance, Performance] = [new Performance(), new Performance()];
  private counting = false;

  constructor(engine: Pick<MicEngine, "readPitch">) {
    this.engine = engine;
  }

  /** Takes in what the mics have heard since last time. Call at least four times a second. */
  poll(): void {
    const heard = [this.engine.readPitch(0), this.engine.readPitch(1)] as const;
    for (const slot of MIC_SLOTS) {
      const history = this.history[slot];
      const other = heard[slot === 0 ? 1 : 0];
      const mine = heard[slot];
      mine.forEach((frame, i) => {
        // Both batches end now, so matching from the end lines the two mics up in time.
        const beside = other[other.length - mine.length + i];
        const kept = isCrosstalk(frame, beside) ? { ...frame, note: null } : frame;
        // Numbering starts again when a mic reconnects.
        if (kept.index <= (history.at(-1)?.index ?? 0)) history.length = 0;
        history.push(kept);
        if (this.counting) this.performances[slot].add(kept);
      });
      const newest = history.at(-1);
      if (newest) {
        const oldest = newest.index - HISTORY_SECONDS / newest.seconds;
        const stale = history.findIndex((frame) => frame.index >= oldest);
        if (stale > 0) history.splice(0, stale);
      }
    }
  }

  /** Says whether what's heard from now on goes towards a score. */
  count(on: boolean): void {
    this.poll();
    this.counting = on;
  }

  /** The last few seconds from one mic, oldest first. */
  recent(slot: MicSlot): readonly PitchFrame[] {
    return this.history[slot];
  }

  /** Starts a new song. */
  begin(): void {
    this.performances = [new Performance(), new Performance()];
  }

  /** The score for each mic that did enough singing. */
  scores(): MicScore[] {
    return MIC_SLOTS.flatMap((slot) => {
      const score = this.performances[slot].score();
      return score ? [{ slot, score }] : [];
    });
  }
}

function isCrosstalk(frame: PitchFrame, beside: PitchFrame | undefined): boolean {
  if (frame.note === null || !beside || beside.note === null) return false;
  return Math.abs(frame.note - beside.note) < 0.5 && beside.level - frame.level > CROSSTALK_DB;
}
