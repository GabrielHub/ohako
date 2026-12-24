/**
 * How the queue takes turns.
 *
 * Songs play in ascending `order`, which packs a round and the time the song was added into
 * one number: everyone's first song is in one round, their second in the next. A newcomer
 * lands behind the people already waiting for their first turn, and ahead of anyone's second.
 */
const ROUND = 1e13; // larger than any timestamp in ms, small enough to stay an exact integer

type Turn = { singer: string; order: number };

export function roundOf(order: number): number {
  return Math.max(0, Math.floor(order / ROUND));
}

export function firstOrderOf(round: number): number {
  return round * ROUND;
}

export function orderIn(round: number, now: number): number {
  return round * ROUND + now;
}

/** People type their name a little differently on each phone. */
export function sameSinger(a: string, b: string): boolean {
  return key(a) === key(b);
}

function key(singer: string): string {
  return singer.trim().toLowerCase();
}

/** The round a singer's next song belongs to: one after their latest, never before `floor`. */
export function nextRound(singer: string, turns: Turn[], floor: number): number {
  let round = floor;
  for (const turn of turns) {
    if (sameSinger(turn.singer, singer)) round = Math.max(round, roundOf(turn.order) + 1);
  }
  return round;
}

/**
 * New orders for a queue that's switching to taking turns. `taken` holds the turns people
 * have already had this round, including the song that's playing.
 */
export function arrange(queued: Turn[], taken: Turn[], floor: number, now: number): number[] {
  const turns = [...taken];
  return queued.map(({ singer }, index) => {
    const order = orderIn(nextRound(singer, turns, floor), now + index);
    turns.push({ singer, order });
    return order;
  });
}
