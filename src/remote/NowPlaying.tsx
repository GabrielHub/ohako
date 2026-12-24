import { useMutation } from "convex/react";
import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { Wipe } from "../components/Wipe";
import { useJustBegan, useSongFraction, type Room, type Song } from "../lib/room";

type NowPlayingProps = { code: string; room: Room; current: Song; mine: boolean };

type Asking = { songId: string; action: "skip" | "restart" };

const ASK_FOR_MS = 5000;

/** The song that's on, with the controls everyone in the room shares. */
export function NowPlaying({ code, room, current, mine }: NowPlayingProps) {
  const fraction = useSongFraction(room);
  const begin = useMutation(api.playback.begin);
  const setPaused = useMutation(api.playback.setPaused);
  const startOver = useMutation(api.playback.startOver);
  const advance = useMutation(api.playback.advance);
  const paused = room.status === "paused";
  const handingOver = room.status === "ready";
  const song = { code, songId: current._id };
  const justBegan = useJustBegan(room);

  // Skip and start over change things for the whole room, so they ask first. The question
  // belongs to one song: if the next one starts, it goes away.
  const [asking, setAsking] = useState<Asking | null>(null);
  useEffect(() => {
    if (!asking) return;
    const timer = window.setTimeout(() => setAsking(null), ASK_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [asking]);
  const question = asking?.songId === current._id ? asking.action : null;
  const whose = mine ? "your song" : `${current.singer}'s song`;

  function confirm() {
    if (question === "skip")
      void advance({ code, fromId: current._id, outcome: "skipped", confirmed: true });
    else void startOver(song);
    setAsking(null);
  }

  function togglePause() {
    if (!justBegan()) void setPaused({ ...song, paused: !paused });
  }

  return (
    <div className="mt-4">
      <p className="text-sm">
        {handingOver ? "Up now" : paused ? "Paused" : "Singing now"}
        <span className="font-extrabold">, {current.singer}</span>
      </p>
      <Wipe text={current.title} progress={fraction} truncate className="mt-1 text-xl" />

      {question ? (
        <div className="mt-4 flex items-center gap-2" role="group" aria-label="Are you sure?">
          <p className="min-w-0 flex-1 truncate font-extrabold">
            {question === "skip" ? `Skip ${whose}?` : `Restart ${whose}?`}
          </p>
          <ControlButton autoFocus onClick={confirm} loud>
            {question === "skip" ? "Skip" : "Restart"}
          </ControlButton>
          <ControlButton onClick={() => setAsking(null)}>Cancel</ControlButton>
        </div>
      ) : (
        <div className="mt-4 flex items-center gap-2">
          {handingOver ? (
            <ControlButton wide loud onClick={() => void begin(song)}>
              <Play aria-hidden="true" size={20} strokeWidth={3} />
              Start now
            </ControlButton>
          ) : (
            <>
              <ControlButton wide loud onClick={togglePause}>
                {paused ? (
                  <Play aria-hidden="true" size={20} strokeWidth={3} />
                ) : (
                  <Pause aria-hidden="true" size={20} strokeWidth={3} />
                )}
                {paused ? "Resume" : "Pause"}
              </ControlButton>
              <ControlButton onClick={() => setAsking({ songId: current._id, action: "restart" })}>
                <RotateCcw aria-hidden="true" size={18} strokeWidth={2.5} />
                Restart
              </ControlButton>
            </>
          )}
          <ControlButton onClick={() => setAsking({ songId: current._id, action: "skip" })}>
            <SkipForward aria-hidden="true" size={18} strokeWidth={2.5} />
            Skip
          </ControlButton>
        </div>
      )}
    </div>
  );
}

type ControlButtonProps = {
  onClick: () => void;
  children: ReactNode;
  loud?: boolean;
  wide?: boolean;
  autoFocus?: boolean;
};

function ControlButton({ onClick, children, loud, wide, autoFocus }: ControlButtonProps) {
  return (
    <button
      type="button"
      autoFocus={autoFocus}
      onClick={onClick}
      className={`flex h-12 items-center justify-center gap-1.5 rounded-full px-3.5 ${
        wide ? "min-w-0 flex-1" : "shrink-0"
      } ${loud ? "bg-wipe text-dusk font-extrabold" : "bg-dusk text-sm font-bold text-white"}`}
    >
      {children}
    </button>
  );
}
