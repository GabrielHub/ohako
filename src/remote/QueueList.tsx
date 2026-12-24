import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { ArrowUpToLine, Check, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { formatDuration, type Room, type Song } from "../lib/room";

type QueueListProps = {
  code: string;
  room: Room;
  singer: string;
  current: Song | null;
  upNext: Song[];
  failed: Song[];
  /** Songs added from this phone. */
  mine: ReadonlySet<string>;
  onAdded: (songId: string) => void;
};

/** Who's waiting, what couldn't be played, and what's been sung tonight. */
export function QueueList(props: QueueListProps) {
  const { code, room, singer, current, upNext, failed, mine, onAdded } = props;
  const remove = useMutation(api.songs.remove);
  const singNext = useMutation(api.songs.singNext);
  const setTakeTurns = useMutation(api.songs.setTakeTurns);
  const [removing, setRemoving] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const takeTurns = room.takeTurns !== false;

  function confirmRemove(song: Song) {
    void remove({ songId: song._id });
    setRemoving(null);
    setAnnouncement(`Removed ${song.title}`);
    // The button just pressed is about to go, and would take the reader's place with it.
    headingRef.current?.focus({ preventScroll: true });
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <p role="status" className="sr-only">
        {announcement}
      </p>

      <section>
        <h2 ref={headingRef} tabIndex={-1} className="text-lg font-extrabold outline-none">
          Up next
        </h2>
        {upNext.length === 0 ? (
          <p className="text-haze mt-1 max-w-[36ch]">
            {current
              ? "Nothing queued after this song."
              : "No songs yet. Add one from Songs and it starts on the big screen."}
          </p>
        ) : (
          <ol>
            {upNext.map((song, index) => (
              <li
                key={song._id}
                className="border-dusk flex min-h-18 items-center gap-3 border-b-2 py-3 last:border-b-0"
              >
                {removing === song._id ? (
                  <>
                    <p className="line-clamp-2 min-w-0 flex-1 text-sm font-extrabold">
                      Remove {mine.has(song._id) ? "your song" : `${song.singer}'s song`}?
                    </p>
                    <button
                      type="button"
                      autoFocus
                      onClick={() => confirmRemove(song)}
                      className="bg-wipe text-dusk h-11 shrink-0 rounded-full px-4 text-sm font-extrabold"
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      onClick={() => setRemoving(null)}
                      className="bg-dusk h-11 shrink-0 rounded-full px-4 text-sm font-bold text-white"
                    >
                      Keep
                    </button>
                  </>
                ) : (
                  <>
                    <span
                      aria-hidden="true"
                      className="font-display text-haze w-7 shrink-0 text-center text-lg"
                    >
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm leading-snug font-extrabold">
                        {song.title}
                      </p>
                      <p className="truncate text-xs">
                        <span className="text-wipe font-bold">
                          {mine.has(song._id) ? `${song.singer} (you)` : song.singer}
                        </span>
                        {song.durationSec !== undefined && (
                          <span className="text-haze">, {formatDuration(song.durationSec)}</span>
                        )}
                      </p>
                    </div>
                    {index > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          void singNext({ songId: song._id });
                          setAnnouncement(`${song.title} is next`);
                        }}
                        aria-label={`Sing ${song.title} next`}
                        title="Sing this next"
                        className="bg-dusk grid size-11 shrink-0 place-items-center rounded-full text-white"
                      >
                        <ArrowUpToLine aria-hidden="true" size={18} strokeWidth={2.5} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setRemoving(song._id)}
                      aria-label={`Remove ${song.title}`}
                      title="Remove"
                      className="bg-dusk grid size-11 shrink-0 place-items-center rounded-full text-white"
                    >
                      <Trash2 aria-hidden="true" size={18} strokeWidth={2.5} />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ol>
        )}

        <button
          type="button"
          role="switch"
          aria-checked={takeTurns}
          onClick={() => void setTakeTurns({ code, on: !takeTurns })}
          className="mt-4 flex w-full items-center gap-4 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-extrabold">Take turns</span>
            <span className="text-haze block text-sm">
              {takeTurns
                ? "Everyone sings once before anyone sings twice."
                : "New songs go to the end of the queue."}
            </span>
          </span>
          <span
            aria-hidden="true"
            className={`flex h-8 w-14 shrink-0 items-center rounded-full p-1 ${
              takeTurns ? "bg-wipe justify-end" : "bg-dusk justify-start"
            }`}
          >
            <span className={`size-6 rounded-full ${takeTurns ? "bg-dusk" : "bg-haze"}`} />
          </span>
        </button>
      </section>

      {failed.length > 0 && (
        <section>
          <h2 className="text-lg font-extrabold">Couldn't play</h2>
          <ul className="mt-1 grid gap-2">
            {failed.map((song) => (
              <li key={song._id} className="text-sm">
                <p className="truncate font-bold">{song.title}</p>
                <p className="text-wipe truncate text-xs font-bold">{song.singer}</p>
              </li>
            ))}
          </ul>
          <p className="text-haze mt-2 max-w-[42ch] text-sm">
            Their uploaders don't allow playing outside YouTube. Add another version within 20
            minutes and it takes the same place in the queue.
          </p>
        </section>
      )}

      <SungTonight code={code} room={room} singer={singer} onAdded={onAdded} />
    </div>
  );
}

type SungTonightProps = Pick<QueueListProps, "code" | "room" | "singer" | "onAdded">;

function SungTonight({ code, room, singer, onAdded }: SungTonightProps) {
  const history = useQuery(api.songs.history, { roomId: room._id });
  const add = useMutation(api.songs.add);
  const putBack = useMutation(api.songs.putBack);
  const [busy, setBusy] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!history || history.length === 0) return null;

  async function again(song: Song) {
    if (busy) return;
    setBusy(song._id);
    setAdded(null);
    setError(null);
    try {
      if (song.state === "skipped") await putBack({ songId: song._id });
      else {
        const { videoId, title, channel, durationSec } = song;
        onAdded(await add({ code, videoId, title, channel, durationSec, singer }));
        setAdded(song._id);
      }
    } catch (cause) {
      const known = cause instanceof ConvexError && typeof cause.data === "string";
      setError(known ? String(cause.data) : "That song wasn't added. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section>
      <h2 className="text-lg font-extrabold">Sung tonight</h2>
      <p role="status" className="sr-only">
        {added !== null && "Added to the queue"}
      </p>
      {error && (
        <p role="alert" className="bg-wipe text-dusk mt-2 rounded-lg px-4 py-3 text-sm font-bold">
          {error}
        </p>
      )}
      <ul>
        {history.map((song) => {
          const skipped = song.state === "skipped";
          const action = skipped ? "Put back" : "Sing it too";
          return (
            <li
              key={song._id}
              className="border-dusk flex items-center gap-3 border-b-2 py-3 last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm leading-snug font-bold">{song.title}</p>
                <p className="text-haze truncate text-xs">
                  {song.singer}
                  {skipped && ", skipped"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void again(song)}
                aria-disabled={busy === song._id}
                aria-label={`${action}: ${song.title}`}
                className="bg-dusk flex h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-bold text-white aria-disabled:opacity-60"
              >
                {added === song._id && (
                  <Check aria-hidden="true" size={18} strokeWidth={3} className="text-wipe" />
                )}
                {added === song._id ? "Added" : action}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
