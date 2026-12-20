import { useMutation, useQuery } from "convex/react";
import {
  ListMusic,
  Pause,
  Play,
  RotateCcw,
  Search,
  SkipForward,
  SlidersHorizontal,
} from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { api } from "../../convex/_generated/api";
import { SoundControls } from "../components/SoundControls";
import { Wipe } from "../components/Wipe";
import {
  loadName,
  normalizeCode,
  saveName,
  useSongFraction,
  type Room,
  type Song,
} from "../lib/room";
import { FindSongs } from "../remote/FindSongs";
import { QueueList } from "../remote/QueueList";

/** The phone remote: add songs, see the queue, control playback and the mic sound. */
export function Remote() {
  const params = useParams();
  const code = normalizeCode(params.code ?? "");
  const room = useQuery(api.rooms.get, { code });
  const songs = useQuery(api.songs.list, { code });
  const [name, setName] = useState(loadName);
  const [renaming, setRenaming] = useState(false);

  if (room === undefined || songs === undefined) {
    return (
      <Centered>
        <h1 className="lyric text-3xl">Finding the room</h1>
      </Centered>
    );
  }

  if (room === null || songs === null) {
    return (
      <Centered>
        <h1 className="lyric text-3xl">No room with that code</h1>
        <p className="text-haze mt-4 max-w-[34ch]">
          Check the four letters on the big screen. Rooms close a few days after the last song.
        </p>
        <Link
          to="/"
          className="bg-wipe text-dusk mt-8 inline-flex h-12 items-center rounded-full px-6 font-extrabold"
        >
          Enter a different code
        </Link>
      </Centered>
    );
  }

  if (!name || renaming) {
    return (
      <NameForm
        code={code}
        initial={name}
        onSave={(next) => {
          saveName(next);
          setName(next);
          setRenaming(false);
        }}
      />
    );
  }

  return (
    <RemoteRoom
      code={code}
      room={room}
      name={name}
      current={songs.current}
      upNext={songs.upNext}
      failed={songs.failed}
      onRename={() => setRenaming(true)}
    />
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div>{children}</div>
    </main>
  );
}

type NameFormProps = { code: string; initial: string; onSave: (name: string) => void };

function NameForm({ code, initial, onSave }: NameFormProps) {
  const [value, setValue] = useState(initial);
  const trimmed = value.trim();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (trimmed) onSave(trimmed.slice(0, 24));
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center p-6">
      <p className="text-haze text-sm">
        Room <span className="text-wipe font-display tracking-[0.08em]">{code}</span>
      </p>
      <h1 className="lyric mt-2 text-4xl">Who's singing?</h1>
      <p className="text-haze mt-3">Your name goes on the big screen next to your songs.</p>
      <form onSubmit={onSubmit} className="mt-6 grid gap-3">
        <label htmlFor="singer-name" className="sr-only">
          Your name
        </label>
        <input
          id="singer-name"
          autoFocus
          autoComplete="given-name"
          maxLength={24}
          placeholder="Your name"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="bg-dusk placeholder:text-haze/70 h-14 rounded-full px-6 text-lg font-bold text-white"
        />
        <button
          type="submit"
          disabled={!trimmed}
          className="bg-wipe text-dusk h-14 rounded-full text-lg font-extrabold disabled:opacity-50"
        >
          {initial ? "Save name" : "Join the room"}
        </button>
      </form>
    </main>
  );
}

type Tab = "songs" | "queue" | "sound";

type RemoteRoomProps = {
  code: string;
  room: Room;
  name: string;
  current: Song | null;
  upNext: Song[];
  failed: Song[];
  onRename: () => void;
};

function RemoteRoom({ code, room, name, current, upNext, failed, onRename }: RemoteRoomProps) {
  const [tab, setTab] = useState<Tab>("songs");
  const fraction = useSongFraction(room);
  const setPaused = useMutation(api.playback.setPaused);
  const startOver = useMutation(api.playback.startOver);
  const advance = useMutation(api.playback.advance);
  const paused = room.status === "paused";

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <header className="bg-screen sticky top-0 z-10 px-5 pt-4 pb-5">
        <div className="flex items-baseline justify-between gap-4 text-sm">
          <p>
            Room <span className="font-display text-wipe tracking-[0.08em]">{code}</span>
          </p>
          <button
            type="button"
            onClick={onRename}
            className="min-w-0 truncate underline decoration-2 underline-offset-4"
          >
            Singing as <span className="font-extrabold">{name}</span>
          </button>
        </div>

        {current ? (
          <div className="mt-4">
            <p className="text-sm">
              {paused ? "Paused" : "Singing now"}
              <span className="font-extrabold">, {current.singer}</span>
            </p>
            <Wipe text={current.title} progress={fraction} truncate className="mt-1 text-xl" />
            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void setPaused({ code, paused: !paused })}
                className="bg-wipe text-dusk flex h-12 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-3 font-extrabold"
              >
                {paused ? (
                  <Play aria-hidden="true" size={20} strokeWidth={3} />
                ) : (
                  <Pause aria-hidden="true" size={20} strokeWidth={3} />
                )}
                {paused ? "Resume" : "Pause"}
              </button>
              <button
                type="button"
                onClick={() => void startOver({ code })}
                className="bg-dusk flex h-12 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-bold text-white"
              >
                <RotateCcw aria-hidden="true" size={18} strokeWidth={2.5} />
                Start over
              </button>
              <button
                type="button"
                onClick={() => void advance({ code, fromId: current._id, outcome: "skipped" })}
                className="bg-dusk flex h-12 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-bold text-white"
              >
                <SkipForward aria-hidden="true" size={18} strokeWidth={2.5} />
                Skip
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4">
            <p className="lyric text-2xl">Nothing playing yet</p>
            <p className="mt-2 text-sm">Add a song and it starts on the big screen.</p>
          </div>
        )}
      </header>

      <main className="flex-1 px-5 pt-5 pb-28">
        {tab === "songs" && <FindSongs code={code} singer={name} />}
        {tab === "queue" && <QueueList current={current} upNext={upNext} failed={failed} />}
        {tab === "sound" && (
          <div className="grid gap-6">
            {room.micCount === 0 && (
              <p className="bg-dusk rounded-lg px-4 py-3 text-sm font-bold">
                The mics are off. Turn them on from the big screen to hear these settings.
              </p>
            )}
            <SoundControls room={room} code={code} trims />
          </div>
        )}
      </main>

      <nav
        aria-label="Sections"
        className="bg-dusk fixed inset-x-0 bottom-0 z-10 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto grid max-w-xl grid-cols-3">
          <TabButton label="Songs" selected={tab === "songs"} onClick={() => setTab("songs")}>
            <Search aria-hidden="true" size={22} strokeWidth={2.5} />
          </TabButton>
          <TabButton
            label={upNext.length > 0 ? `Queue (${upNext.length})` : "Queue"}
            selected={tab === "queue"}
            onClick={() => setTab("queue")}
          >
            <ListMusic aria-hidden="true" size={22} strokeWidth={2.5} />
          </TabButton>
          <TabButton label="Sound" selected={tab === "sound"} onClick={() => setTab("sound")}>
            <SlidersHorizontal aria-hidden="true" size={22} strokeWidth={2.5} />
          </TabButton>
        </div>
      </nav>
    </div>
  );
}

type TabButtonProps = {
  label: string;
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
};

function TabButton({ label, selected, onClick, children }: TabButtonProps) {
  return (
    <button
      type="button"
      aria-current={selected ? "page" : undefined}
      onClick={onClick}
      className={`flex h-16 flex-col items-center justify-center gap-0.5 text-xs font-extrabold ${
        selected ? "text-wipe" : "text-haze"
      }`}
    >
      {children}
      {label}
    </button>
  );
}
