import { useMutation } from "convex/react";
import { ArrowUpToLine, Trash2 } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { formatDuration, type Song } from "../lib/room";

type QueueListProps = {
  current: Song | null;
  upNext: Song[];
  failed: Song[];
};

/** Who's singing, who's waiting, and anything that couldn't be played. */
export function QueueList({ current, upNext, failed }: QueueListProps) {
  const remove = useMutation(api.songs.remove);
  const singNext = useMutation(api.songs.singNext);

  if (!current && upNext.length === 0 && failed.length === 0) {
    return (
      <p className="text-haze max-w-[36ch]">
        No songs yet. Add one from Songs and it starts on the big screen.
      </p>
    );
  }

  return (
    <div className="grid gap-8">
      {current && (
        <section>
          <h2 className="text-haze text-sm">Singing now</h2>
          <p className="mt-1 leading-snug font-extrabold">{current.title}</p>
          <p className="text-wipe text-sm font-bold">{current.singer}</p>
        </section>
      )}

      <section>
        <h2 className="text-haze text-sm">Up next</h2>
        {upNext.length === 0 ? (
          <p className="mt-1">Nothing queued after this.</p>
        ) : (
          <ol>
            {upNext.map((song, index) => (
              <li
                key={song._id}
                className="border-dusk flex items-center gap-3 border-b-2 py-3 last:border-b-0"
              >
                <span
                  aria-hidden="true"
                  className="font-display text-haze w-7 shrink-0 text-center text-lg"
                >
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm leading-snug font-extrabold">{song.title}</p>
                  <p className="truncate text-xs">
                    <span className="text-wipe font-bold">{song.singer}</span>
                    {song.durationSec !== undefined && (
                      <span className="text-haze">, {formatDuration(song.durationSec)}</span>
                    )}
                  </p>
                </div>
                {index > 0 && (
                  <button
                    type="button"
                    onClick={() => void singNext({ songId: song._id })}
                    aria-label={`Move ${song.title} to the front`}
                    title="Sing this next"
                    className="bg-dusk grid size-11 shrink-0 place-items-center rounded-full text-white"
                  >
                    <ArrowUpToLine aria-hidden="true" size={18} strokeWidth={2.5} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void remove({ songId: song._id })}
                  aria-label={`Remove ${song.title}`}
                  title="Remove"
                  className="bg-dusk grid size-11 shrink-0 place-items-center rounded-full text-white"
                >
                  <Trash2 aria-hidden="true" size={18} strokeWidth={2.5} />
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>

      {failed.length > 0 && (
        <section>
          <h2 className="text-haze text-sm">Couldn't play</h2>
          <ul className="mt-1 grid gap-1">
            {failed.map((song) => (
              <li key={song._id} className="truncate text-sm font-bold">
                {song.title}
              </li>
            ))}
          </ul>
          <p className="text-haze mt-2 max-w-[42ch] text-sm">
            Their uploaders don't allow playing outside YouTube. Another version of the same song
            usually works.
          </p>
        </section>
      )}
    </div>
  );
}
