import { useAction, useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { Check, LoaderCircle, Plus, Search } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { api } from "../../convex/_generated/api";
import type { Video } from "../../convex/youtube";
import { formatDuration } from "../lib/room";
import { parseVideoId, thumbnailUrl } from "../lib/youtube";

type Flavor = "karaoke" | "lyrics" | "any";

const FLAVORS: { id: Flavor; name: string }[] = [
  { id: "karaoke", name: "Karaoke" },
  { id: "lyrics", name: "Lyric videos" },
  { id: "any", name: "Anything" },
];

type Results =
  | { state: "empty" }
  | { state: "searching" }
  | { state: "videos"; videos: Video[] }
  | { state: "message"; text: string };

type FindSongsProps = {
  code: string;
  singer: string;
  onAdded: (songId: string) => void;
};

/** Search YouTube, or paste a link, and add songs to the room's queue. */
export function FindSongs({ code, singer, onAdded }: FindSongsProps) {
  const [text, setText] = useState("");
  const [flavor, setFlavor] = useState<Flavor>("karaoke");
  const [results, setResults] = useState<Results>({ state: "empty" });
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState<ReadonlySet<string>>(new Set());
  /** Read out by screen readers; everyone else can see it happen. */
  const [announcement, setAnnouncement] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const search = useAction(api.youtube.search);
  const lookup = useAction(api.youtube.lookup);
  const addSong = useMutation(api.songs.add);
  // Only the latest request may fill the list; slower earlier ones are dropped.
  const request = useRef(0);
  // The same ids as `adding`, but up to date between renders, however fast the taps come.
  const underway = useRef(new Set<string>());

  async function find(input: string, chosenFlavor: Flavor) {
    const query = input.trim();
    if (!query) return;
    const mine = ++request.current;
    const show = (next: Results) => {
      if (mine !== request.current) return;
      setResults(next);
      if (next.state === "message") setAnnouncement(next.text);
      if (next.state === "videos") {
        const count = next.videos.length;
        setAnnouncement(count === 1 ? "1 result" : `${count} results`);
      }
    };
    setResults({ state: "searching" });
    setAnnouncement("Searching");
    setAddError(null);

    try {
      const videoId = parseVideoId(query);
      if (videoId) {
        const found = await lookup({ videoId });
        if (found.ok) show({ state: "videos", videos: [found.video] });
        else if (found.reason === "blocked") {
          show({
            state: "message",
            text: "That video's uploader doesn't allow it to play outside YouTube. Try another version of the song.",
          });
        } else if (found.reason === "not_found") {
          show({ state: "message", text: "No video at that link. Check it and paste again." });
        } else {
          show({ state: "message", text: "Couldn't reach YouTube. Try again in a moment." });
        }
        return;
      }

      const found = await search({ query, flavor: chosenFlavor });
      if (found.ok) {
        show(
          found.videos.length > 0
            ? { state: "videos", videos: found.videos }
            : { state: "message", text: `Nothing found for "${query}". Try fewer words.` },
        );
      } else if (found.reason === "no_key") {
        show({
          state: "message",
          text: "Search isn't set up for this room yet. Find the song in YouTube, copy its link and paste it here.",
        });
      } else if (found.reason === "quota") {
        show({
          state: "message",
          text: "YouTube search has reached today's limit. Find the song in YouTube, copy its link and paste it here.",
        });
      } else {
        show({ state: "message", text: "Search didn't go through. Try again in a moment." });
      }
    } catch {
      show({ state: "message", text: "Search didn't go through. Check your connection." });
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    // Puts the phone's keyboard away so the results are visible.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    void find(text, flavor);
  }

  function chooseFlavor(next: Flavor) {
    setFlavor(next);
    if (results.state !== "empty" && !parseVideoId(text)) void find(text, next);
  }

  async function add(video: Video) {
    // On slow Wi-Fi it's tempting to tap again, and every tap would queue another copy.
    if (underway.current.has(video.videoId)) return;
    underway.current.add(video.videoId);
    setAdding((previous) => new Set(previous).add(video.videoId));
    setAddError(null);
    try {
      const songId = await addSong({
        code,
        videoId: video.videoId,
        title: video.title,
        channel: video.channel,
        durationSec: video.durationSec,
        singer,
      });
      onAdded(songId);
      setAdded((previous) => new Set(previous).add(video.videoId));
      setAnnouncement(`Added ${video.title}`);
    } catch (error) {
      setAddError(
        error instanceof ConvexError && typeof error.data === "string"
          ? error.data
          : "That song wasn't added. Try again.",
      );
    } finally {
      underway.current.delete(video.videoId);
      setAdding((previous) => {
        const next = new Set(previous);
        next.delete(video.videoId);
        return next;
      });
    }
  }

  return (
    <div>
      <form onSubmit={onSubmit} role="search" className="flex gap-2">
        <label htmlFor="song-search" className="sr-only">
          Song, artist or YouTube link
        </label>
        <input
          id="song-search"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          placeholder="Song, artist or YouTube link"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="bg-dusk placeholder:text-haze/70 h-13 min-w-0 flex-1 rounded-full px-5 text-base font-bold text-white"
        />
        <button
          type="submit"
          aria-label="Search"
          className="bg-wipe text-dusk grid size-13 shrink-0 place-items-center rounded-full"
        >
          <Search aria-hidden="true" size={22} strokeWidth={3} />
        </button>
      </form>

      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Kind of video">
        {FLAVORS.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={flavor === option.id}
            onClick={() => chooseFlavor(option.id)}
            className={
              flavor === option.id
                ? "h-10 rounded-full bg-white px-4 text-sm font-extrabold text-dusk"
                : "bg-dusk h-10 rounded-full px-4 text-sm font-bold text-white"
            }
          >
            {option.name}
          </button>
        ))}
      </div>

      {addError && (
        <p role="alert" className="bg-wipe text-dusk mt-4 rounded-lg px-4 py-3 text-sm font-bold">
          {addError}
        </p>
      )}

      <p role="status" className="sr-only">
        {announcement}
      </p>

      <div className="mt-5">
        {results.state === "empty" && (
          <p className="text-haze max-w-[42ch]">
            Karaoke versions have the singer taken out. Lyric videos keep the original vocals, which
            helps if you don't know the tune well.
          </p>
        )}
        {results.state === "searching" && <p className="text-haze">Searching</p>}
        {results.state === "message" && <p className="max-w-[42ch] font-bold">{results.text}</p>}
        {results.state === "videos" && (
          <ul>
            {results.videos.map((video) => {
              const isAdded = added.has(video.videoId);
              const isAdding = adding.has(video.videoId);
              return (
                <li
                  key={video.videoId}
                  className="border-dusk flex items-center gap-3 border-b-2 py-3 last:border-b-0"
                >
                  <img
                    src={thumbnailUrl(video.videoId)}
                    alt=""
                    width={96}
                    height={54}
                    loading="lazy"
                    className="bg-dusk h-[54px] w-24 shrink-0 rounded-md object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm leading-snug font-extrabold">
                      {video.title}
                    </p>
                    <p className="text-haze truncate text-xs">
                      {[video.channel, formatDuration(video.durationSec)]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void add(video)}
                    aria-disabled={isAdding}
                    aria-label={isAdded ? `Add ${video.title} again` : `Add ${video.title}`}
                    className={`grid size-12 shrink-0 place-items-center rounded-full ${
                      isAdded ? "bg-dusk text-wipe" : "bg-wipe text-dusk"
                    }`}
                  >
                    {isAdding ? (
                      <LoaderCircle
                        aria-hidden="true"
                        size={22}
                        strokeWidth={3}
                        className="animate-spin"
                      />
                    ) : isAdded ? (
                      <Check aria-hidden="true" size={22} strokeWidth={3} />
                    ) : (
                      <Plus aria-hidden="true" size={22} strokeWidth={3} />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
