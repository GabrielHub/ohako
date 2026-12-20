import { useMutation, useQuery } from "convex/react";
import { Maximize, Minimize, SkipForward, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { api } from "../../convex/_generated/api";
import { QrCode } from "../components/QrCode";
import { Wipe } from "../components/Wipe";
import {
  joinHost,
  joinUrl,
  normalizeCode,
  useSongFraction,
  type Room,
  type Song,
} from "../lib/room";
import { MicConsole } from "../stage/MicConsole";
import { useMics } from "../stage/useMics";
import { usePlayer } from "../stage/usePlayer";

/** The host screen: plays the videos, runs the mics, shows who's up. */
export function Stage() {
  const params = useParams();
  const code = normalizeCode(params.code ?? "");
  const room = useQuery(api.rooms.get, { code });
  const songs = useQuery(api.songs.list, { code });

  if (room === undefined || songs === undefined) {
    return <Message title="Opening the room" />;
  }
  if (room === null || songs === null) {
    return (
      <Message title="This room has closed">
        <p className="text-haze mt-4 max-w-[40ch]">
          Rooms are cleared a few days after the last song. Start a new one and share its code.
        </p>
        <Link
          to="/"
          className="bg-wipe text-dusk mt-8 inline-flex h-12 items-center rounded-full px-6 font-extrabold"
        >
          Start a new room
        </Link>
      </Message>
    );
  }
  return <StageRoom code={code} room={room} current={songs.current} upNext={songs.upNext} />;
}

function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-8 text-center">
      <div>
        <h1 className="lyric text-4xl">{title}</h1>
        {children}
      </div>
    </main>
  );
}

type StageRoomProps = { code: string; room: Room; current: Song | null; upNext: Song[] };

function StageRoom({ code, room, current, upNext }: StageRoomProps) {
  // Browsers hold back sound until the page has been clicked once. Arriving from the home
  // page's button counts; reloading this page doesn't, so that case gets a curtain.
  const [opened, setOpened] = useState(() => navigator.userActivation?.hasBeenActive ?? false);
  const [consoleOpen, setConsoleOpen] = useState(true);
  const [fullscreen, setFullscreen] = useState(() => document.fullscreenElement !== null);

  const mics = useMics(code, room.mix);
  const player = usePlayer(code, room, current, opened);
  const fraction = useSongFraction(room);
  const advance = useMutation(api.playback.advance);
  const setPaused = useMutation(api.playback.setPaused);

  // For a few seconds after a song starts, the ticker calls the singer up.
  const currentId = current?._id ?? null;
  const [calledId, setCalledId] = useState<string | null>(null);
  const calling = currentId !== null && calledId !== currentId;
  useEffect(() => {
    if (!currentId) return;
    const timer = window.setTimeout(() => setCalledId(currentId), 7000);
    return () => window.clearTimeout(timer);
  }, [currentId]);

  const skip = useCallback(() => {
    if (current) void advance({ code, fromId: current._id, outcome: "skipped" });
  }, [advance, code, current]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => {});
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const paused = room.status === "paused";
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("input, select, textarea, button, a")) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === " " && currentId) {
        event.preventDefault();
        void setPaused({ code, paused: !paused });
      } else if (key === "n") skip();
      else if (key === "m") setConsoleOpen((open) => !open);
      else if (key === "f") toggleFullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [code, currentId, paused, setPaused, skip, toggleFullscreen]);

  // Keep the screen awake while the room is open.
  useEffect(() => {
    if (!opened || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let released = false;
    const acquire = async () => {
      try {
        const next = await navigator.wakeLock.request("screen");
        if (released) void next.release();
        else lock = next;
      } catch {
        // Refused, for example on low battery. The video usually keeps the screen on anyway.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, [opened]);

  const next = upNext[0];
  const notice = player.blocked
    ? "The browser is holding the video until you click."
    : player.problem;

  return (
    <div className="bg-dusk grid h-dvh grid-rows-[minmax(0,1fr)_auto] overflow-hidden">
      <div
        className={`grid min-h-0 ${consoleOpen ? "grid-cols-[minmax(0,1fr)_clamp(17rem,24vw,23rem)]" : "grid-cols-1"}`}
      >
        <main className="relative min-h-0 bg-black [container-type:size]">
          <div
            ref={player.hostRef}
            className={`stage-player ${current ? "" : "invisible"}`}
            style={{ width: "min(100cqw, 100cqh * 16 / 9)" }}
          />
          {!current && <Invitation code={code} />}
        </main>
        {consoleOpen && (
          <aside
            aria-label="Mic desk"
            className="bg-booth border-dusk min-h-0 overflow-y-auto border-l-2"
          >
            <MicConsole code={code} room={room} mics={mics} />
          </aside>
        )}
      </div>

      <footer>
        {notice && (
          <div
            role="alert"
            className="bg-wipe text-dusk flex items-center gap-4 px-6 py-3 font-bold"
          >
            <p className="flex-1">{notice}</p>
            {player.blocked && (
              <button
                type="button"
                onClick={player.unblock}
                className="bg-dusk h-10 rounded-full px-5 font-extrabold text-white"
              >
                Start the video
              </button>
            )}
          </div>
        )}

        <div className="bg-booth grid grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_auto] items-stretch">
          <div className="bg-screen flex items-center gap-4 px-5 py-3">
            <QrCode
              value={joinUrl(code)}
              label={`QR code to join room ${code}`}
              className="size-[4.75rem] shrink-0 rounded-md"
            />
            <div>
              <p className="text-sm">
                Join at <span className="font-extrabold">{joinHost()}</span>
              </p>
              <p className="font-display text-wipe text-[2.6rem] leading-none tracking-[0.08em]">
                {code}
              </p>
            </div>
          </div>

          <div className="flex min-w-0 flex-col justify-center px-6 py-3">
            {current ? (
              <>
                <p className="text-haze text-sm">{paused ? "Paused" : "Singing now"}</p>
                {calling ? (
                  <Wipe
                    key={current._id}
                    once
                    duration={3}
                    text={`${current.singer}, you're up`}
                    truncate
                    className="text-[clamp(1.4rem,2.3vw,2.3rem)]"
                  />
                ) : (
                  <Wipe
                    text={current.title}
                    progress={fraction}
                    truncate
                    className="text-[clamp(1.4rem,2.3vw,2.3rem)]"
                  />
                )}
                <p className="truncate text-sm font-bold">
                  {calling ? current.title : current.singer}
                </p>
              </>
            ) : (
              <p className="text-haze max-w-[44ch]">
                Nothing playing. The next song starts as soon as someone adds it.
              </p>
            )}
          </div>

          <div className="border-dusk flex min-w-0 flex-col justify-center border-l-2 px-6 py-3">
            {next ? (
              <>
                <p className="text-haze text-sm">
                  Next{upNext.length > 1 ? `, then ${upNext.length - 1} more` : ""}
                </p>
                <p className="truncate text-[clamp(1.05rem,1.5vw,1.5rem)] font-extrabold">
                  {next.title}
                </p>
                <p className="truncate text-sm font-bold">{next.singer}</p>
              </>
            ) : (
              current && <p className="text-haze text-sm">Nothing queued after this.</p>
            )}
          </div>

          <div className="flex items-center gap-2 px-4">
            <IconButton label="Skip this song (N)" onClick={skip} disabled={!current}>
              <SkipForward aria-hidden="true" size={22} strokeWidth={2.5} />
            </IconButton>
            <IconButton
              label={consoleOpen ? "Hide the mic desk (M)" : "Show the mic desk (M)"}
              pressed={consoleOpen}
              onClick={() => setConsoleOpen((open) => !open)}
            >
              <SlidersHorizontal aria-hidden="true" size={22} strokeWidth={2.5} />
            </IconButton>
            <IconButton
              label={fullscreen ? "Leave full screen (F)" : "Full screen (F)"}
              onClick={toggleFullscreen}
            >
              {fullscreen ? (
                <Minimize aria-hidden="true" size={22} strokeWidth={2.5} />
              ) : (
                <Maximize aria-hidden="true" size={22} strokeWidth={2.5} />
              )}
            </IconButton>
          </div>
        </div>
      </footer>

      {!opened && (
        <div className="bg-booth fixed inset-0 z-10 grid place-items-center p-8 text-center">
          <div>
            <p className="font-display text-wipe text-6xl tracking-[0.08em]">{code}</p>
            <h1 className="lyric mt-4 text-4xl">The room is ready</h1>
            <p className="text-haze mx-auto mt-4 max-w-[38ch]">
              Browsers hold back sound until a page has been clicked once.
            </p>
            <button
              type="button"
              autoFocus
              onClick={() => setOpened(true)}
              className="bg-wipe text-dusk mt-8 h-14 rounded-full px-8 text-lg font-extrabold"
            >
              Open the room
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

type IconButtonProps = {
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
};

function IconButton({ label, pressed, disabled, onClick, children }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`grid size-12 place-items-center rounded-full disabled:opacity-40 ${
        pressed ? "bg-wipe text-dusk" : "bg-dusk hover:bg-screen text-white"
      }`}
    >
      {children}
    </button>
  );
}

/** What the screen shows between songs: how to join, as big as the room needs. */
function Invitation({ code }: { code: string }) {
  return (
    <div className="bg-booth absolute inset-0 grid place-items-center overflow-hidden p-[4cqw]">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-[5cqw]">
        <div>
          <h1 className="text-[clamp(1.6rem,min(6.2cqw,12cqh),6.5rem)] whitespace-nowrap">
            <span className="block">
              <Wipe once duration={1.4} text="Pick a song" />
            </span>
            <span className="block">
              <Wipe once delay={1.4} duration={2} text="from your phone" />
            </span>
          </h1>
          <p className="text-haze mt-[3cqh] text-[clamp(1rem,min(1.9cqw,3.6cqh),1.9rem)]">
            Scan the code, or open <span className="font-extrabold text-white">{joinHost()}</span>{" "}
            and enter
          </p>
          <p className="font-display text-wipe text-[clamp(2.4rem,min(9cqw,17cqh),9.5rem)] leading-[1.05] tracking-[0.1em]">
            {code}
          </p>
          <a
            href={joinUrl(code)}
            target="_blank"
            rel="noreferrer"
            className="text-haze mt-[2cqh] inline-block text-sm font-bold underline decoration-2 underline-offset-4 hover:text-white"
          >
            No phone handy? Open the remote on this computer
          </a>
        </div>
        <QrCode
          value={joinUrl(code)}
          label={`QR code to join room ${code}`}
          className="w-[min(28cqw,52cqh)] rounded-[1.25rem]"
        />
      </div>
    </div>
  );
}
