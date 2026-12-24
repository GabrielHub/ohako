import { useEffect } from "react";
import { ordinal, type Song } from "../lib/room";

type YourTurnProps = { current: Song | null; upNext: Song[]; mine: ReadonlySet<string> };

/**
 * Tells someone where they are in the queue, on every tab, so nobody misses their call. It
 * uses the name on the song, since friends sometimes share a phone.
 */
export function YourTurn({ current, upNext, mine }: YourTurnProps) {
  const up = current && mine.has(current._id) ? current : null;
  const place = upNext.findIndex((song) => mine.has(song._id));
  const waiting = upNext[place];
  const next = place === 0 && waiting && waiting.singer !== up?.singer ? waiting : null;

  // Phones that can't vibrate ignore this.
  const upId = up?._id;
  useEffect(() => {
    if (upId && "vibrate" in navigator) navigator.vibrate([200, 100, 200]);
  }, [upId]);
  const nextId = next?._id;
  useEffect(() => {
    if (nextId && "vibrate" in navigator) navigator.vibrate(200);
  }, [nextId]);

  const lines: string[] = [];
  if (up) lines.push(`${up.singer}, you're up. Grab a mic.`);
  if (next) lines.push(`${next.singer}, you're next. Get ready.`);
  else if (!up && waiting)
    lines.push(`${waiting.singer}, you're ${ordinal(place + 1)} in the queue.`);

  return (
    <p
      role="status"
      className={`text-sm font-extrabold ${lines.length > 0 ? "mt-3" : ""} ${up || next ? "text-wipe" : ""}`}
    >
      {lines.join(" ")}
    </p>
  );
}
