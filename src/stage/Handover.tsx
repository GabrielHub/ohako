import { useEffect, useState } from "react";
import { Wipe } from "../components/Wipe";
import type { Song } from "../lib/room";
import { ScoreCard } from "./ScoreCard";
import type { Result } from "./useSinging";

const SECONDS = 10;

type HandoverProps = { song: Song; result: Result | null; onBegin: () => void };

/**
 * Between songs: calls the next singer up while the mic changes hands. The lettering fills
 * as the time runs out, like the count-in before a lyric, and then the video starts. If the
 * last singer got a score, it's shown above.
 */
export function Handover({ song, result, onBegin }: HandoverProps) {
  const [left, setLeft] = useState(SECONDS);
  useEffect(() => {
    if (left === 0) {
      onBegin();
      return;
    }
    const timer = window.setTimeout(() => setLeft(left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left, onBegin]);

  // Names run from two letters to twenty-four, so the size follows the length.
  const fit = `min(11cqw, ${result ? 14 : 20}cqh, ${Math.round(112 / Math.max(1, song.singer.length + 1))}cqw)`;

  return (
    <div className="bg-booth absolute inset-0 grid place-items-center overflow-hidden p-[4cqw] text-center">
      <div className="max-w-full min-w-0">
        {result && (
          <div className="mb-[4cqh]">
            <ScoreCard result={result} />
          </div>
        )}
        <h1>
          <span className="block" style={{ fontSize: fit }}>
            <Wipe once duration={SECONDS / 2} text={`${song.singer},`} truncate />
          </span>
          <span className={`block ${result ? "text-[min(6cqw,10cqh)]" : "text-[min(8cqw,15cqh)]"}`}>
            <Wipe once delay={SECONDS / 2} duration={SECONDS / 2} text="you're up" />
          </span>
        </h1>
        <p className="mx-auto mt-[4cqh] line-clamp-2 max-w-[36ch] text-[clamp(1.1rem,min(2.6cqw,5cqh),2.6rem)] leading-snug font-extrabold">
          {song.title}
        </p>
        <div className="mt-[4cqh] flex items-center justify-center gap-5">
          <p className="tabular-nums">{left > 0 ? `Starts in ${left}` : "Starting"}</p>
          <button
            type="button"
            onClick={onBegin}
            className="bg-dusk hover:bg-screen h-12 rounded-full px-6 font-bold"
          >
            Start now
          </button>
        </div>
      </div>
    </div>
  );
}
