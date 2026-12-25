import { Wipe } from "../components/Wipe";
import { noteName, praise } from "../audio/score";
import type { MicScore } from "../audio/singing";
import type { Result } from "./useSinging";

/** How the last singer did. Sized to the video area it's shown in. */
export function ScoreCard({ result }: { result: Result }) {
  const duet = result.scores.length > 1;
  return (
    <section
      aria-label={`${result.singer}'s score`}
      className="bg-screen inline-grid max-w-full gap-[1.4cqh] rounded-[1.25rem] px-[2.4cqw] py-[2.2cqh] text-left"
    >
      <p className="truncate text-[clamp(0.9rem,min(1.6cqw,3cqh),1.7rem)] font-extrabold">
        {result.singer}, that was
      </p>
      <div className={`grid gap-[3cqw] ${duet ? "grid-cols-2" : ""}`}>
        {result.scores.map((mic) => (
          <MicResult key={mic.slot} mic={mic} name={duet ? `Mic ${mic.slot + 1}` : null} />
        ))}
      </div>
    </section>
  );
}

function MicResult({ mic: { slot, score }, name }: { mic: MicScore; name: string | null }) {
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  return (
    <div className="flex min-w-0 items-center gap-[1.6cqw]">
      <p className={`leading-none ${name ? "text-[min(6cqw,12cqh)]" : "text-[min(8cqw,13cqh)]"}`}>
        <Wipe once duration={1.4} text={String(score.total)} />
      </p>
      <div className="text-[clamp(0.8rem,min(1.3cqw,2.5cqh),1.3rem)] leading-snug">
        {name && (
          <p className={`font-extrabold ${slot === 0 ? "text-wipe" : "text-duet"}`}>{name}</p>
        )}
        <p className="font-extrabold">{praise(score)}</p>
        <p>
          On the note {percent(score.tuning)}
          {score.steadiness !== null && `, steady ${percent(score.steadiness)}`}
        </p>
        <p>
          Range {noteName(score.lowest)} to {noteName(score.highest)}
        </p>
      </div>
    </div>
  );
}
