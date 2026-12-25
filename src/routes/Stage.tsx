import { useMutation, useQuery } from "convex/react";
import { Maximize, Mic, MicOff, Minimize, SkipForward, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { api } from "../../convex/_generated/api";
import { QrCode } from "../components/QrCode";
import { Wipe } from "../components/Wipe";
import { useSetMicsMuted } from "../lib/controls";
import {
  joinHost,
  joinUrl,
  normalizeCode,
  useJustBegan,
  useSongFraction,
  type Room,
  type Song,
} from "../lib/room";
import { MicConsole } from "../stage/MicConsole";
import { Handover } from "../stage/Handover";
import { PitchRibbon } from "../stage/PitchRibbon";
import { ScoreCard } from "../stage/ScoreCard";
import { micsWereOn, useMics } from "../stage/useMics";
import { usePlayer } from "../stage/usePlayer";
import { useSinging, type Result } from "../stage/useSinging";

/** The host screen: plays the videos, runs the mics, shows who's up. */
export function Stage() {
  const params = useParams();
  const code = normalizeCode(params.code ?? "");
  const room = useQuery(api.rooms.get, { code });
  const songs = useQuery(api.songs.list, room ? { roomId: room._id } : "skip");

  if (room === null) {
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
  if (room === undefined || songs === undefined) {
    return <Message title="Opening the room" />;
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

  // One screen plays the room. Opening it somewhere else hands it over, so a laptop left
  // open in the corner doesn't play the same song a second behind the TV.
  const [hostId] = useState(() => Math.random().toString(36).slice(2));
  const [claimed, setClaimed] = useState(false);
  const claimHost = useMutation(api.rooms.claimHost);
  useEffect(() => {
    if (opened) void claimHost({ code, hostId }).then(() => setClaimed(true));
  }, [opened, claimHost, code, hostId]);
  const hosting = opened && room.hostId === hostId;
  const replaced = claimed && !hosting;

  const mics = useMics(code, room, hosting);
  const scores = useSinging(mics, room, current, hosting);
  const player = usePlayer(code, room, current, hosting);
  const fraction = useSongFraction(room);
  const advance = useMutation(api.playback.advance);
  const setPaused = useMutation(api.playback.setPaused);

  const beginSong = useMutation(api.playback.begin);
  const setMicsMuted = useSetMicsMuted(code);

  const { on: micsOn, turnOff } = mics;
  useEffect(() => {
    if (replaced && micsOn) void turnOff({ remember: true });
  }, [replaced, micsOn, turnOff]);

  const currentId = current?._id ?? null;
  const begin = useCallback(() => {
    if (currentId) void beginSong({ code, songId: currentId });
  }, [beginSong, code, currentId]);

  const skip = useCallback(() => {
    if (currentId) void advance({ code, fromId: currentId, outcome: "skipped" });
  }, [advance, code, currentId]);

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
  const handingOver = room.status === "ready";
  const muted = room.micsMuted === true;
  const justBegan = useJustBegan(room);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!hosting || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      const on = (selector: string) =>
        target instanceof HTMLElement && target.closest(selector) !== null;
      if (on("input:not([type=range]), textarea, button, a")) return;
      const key = event.key.toLowerCase();
      if (on("select")) {
        // A list of mics keeps the keyboard after a pick. Muting has to work right then, and a
        // letter mustn't jump to another mic.
        if (!["x", "n", "m", "f"].includes(key)) return;
        event.preventDefault();
      }
      if (key === " " && currentId) {
        event.preventDefault();
        if (handingOver) begin();
        else if (!justBegan()) void setPaused({ code, songId: currentId, paused: !paused });
      } else if (key === "x") {
        if (micsOn) setMicsMuted(!muted);
      } else if (key === "n") skip();
      else if (key === "m") setConsoleOpen((open) => !open);
      else if (key === "f") toggleFullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    begin,
    code,
    currentId,
    handingOver,
    hosting,
    justBegan,
    micsOn,
    muted,
    paused,
    setMicsMuted,
    setPaused,
    skip,
    toggleFullscreen,
  ]);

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

  function openRoom() {
    setOpened(true);
    // Reloading the page turned the mics off with it.
    if (micsWereOn()) void mics.turnOn();
  }

  async function takeBack() {
    // The mics wait for the room: until it's ours again, they'd be turned straight off.
    await claimHost({ code, hostId });
    if (micsWereOn()) await mics.turnOn();
  }

  // A clicked button keeps the keyboard, so Space would press it again instead of pausing.
  function releaseFocus(event: MouseEvent) {
    const byMouse = event.detail > 0;
    if (byMouse && event.target instanceof Element) event.target.closest("button")?.blur();
  }

  const [next, ...later] = upNext;

  return (
    <div
      onClickCapture={releaseFocus}
      className="bg-dusk grid h-dvh grid-rows-[minmax(0,1fr)_auto] overflow-hidden"
    >
      <div
        className={`grid min-h-0 ${consoleOpen ? "grid-cols-[minmax(0,1fr)_clamp(17rem,24vw,23rem)]" : "grid-cols-1"}`}
      >
        <main className="relative min-h-0 bg-black [container-type:size]">
          <div
            ref={player.hostRef}
            className={`stage-player ${current ? "" : "invisible"}`}
            style={{ width: "min(100cqw, 100cqh * 16 / 9)" }}
          />
          {!current && <Invitation code={code} result={scores.result} />}
          {current && handingOver && hosting && (
            <Handover key={current._id} song={current} result={scores.result} onBegin={begin} />
          )}
        </main>
        {consoleOpen && (
          <aside
            aria-label="Mic desk"
            className="bg-booth border-dusk min-h-0 overflow-y-auto border-l-2"
          >
            <MicConsole code={code} room={room} mics={mics} scores={scores} />
          </aside>
        )}
      </div>

      <footer>
        {scores.live && <PitchRibbon singing={scores.singing} live={mics.live} />}
        {player.trouble?.kind === "blocked" && (
          <Notice action="Start the video" onAction={player.unblock}>
            The browser is holding the video until you click.
          </Notice>
        )}
        {player.trouble?.kind === "stuck" && (
          <Notice action="Try again" onAction={player.retry}>
            {player.trouble.message} Check the internet connection, or skip to the next song.
          </Notice>
        )}
        {player.failed && (
          <Notice>
            YouTube won't play “{player.failed.title}” here. {player.failed.singer}, pick another
            version and you'll keep your place.
          </Notice>
        )}
        {mics.missing.length > 0 && (
          <Notice>
            {mics.missing.length === 2 ? "Both mics" : `Mic ${(mics.missing[0] ?? 0) + 1}`}{" "}
            disconnected. Check the receiver or cable. The sound comes back when it's plugged in.
          </Notice>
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
                <p className="text-haze text-sm">
                  {handingOver ? "Getting ready" : paused ? "Paused" : "Singing now"}
                </p>
                <Wipe
                  text={current.title}
                  progress={fraction}
                  truncate
                  className="text-[clamp(1.4rem,2.3vw,2.3rem)]"
                />
                <p className="truncate text-sm font-bold">{current.singer}</p>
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
                <p className="text-haze text-sm">Next</p>
                <p className="truncate text-[clamp(1.05rem,1.5vw,1.5rem)] font-extrabold">
                  {next.singer}
                </p>
                <p className="truncate text-sm font-bold">{next.title}</p>
                {later.length > 0 && (
                  <p className="text-haze truncate text-sm">
                    Then{" "}
                    {later
                      .slice(0, 3)
                      .map((song) => song.singer)
                      .join(", ")}
                    {later.length > 3 ? ` and ${later.length - 3} more` : ""}
                  </p>
                )}
              </>
            ) : (
              current && <p className="text-haze text-sm">Nothing queued after this.</p>
            )}
          </div>

          <div className="flex items-center gap-2 px-4">
            <IconButton label="Skip this song (N)" onClick={skip} disabled={!current}>
              <SkipForward aria-hidden="true" size={22} strokeWidth={2.5} />
            </IconButton>
            {mics.on && (
              <IconButton
                label={muted ? "Unmute the mics (X)" : "Mute the mics (X)"}
                pressed={muted}
                onClick={() => setMicsMuted(!muted)}
              >
                {muted ? (
                  <MicOff aria-hidden="true" size={22} strokeWidth={2.5} />
                ) : (
                  <Mic aria-hidden="true" size={22} strokeWidth={2.5} />
                )}
              </IconButton>
            )}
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
        <Curtain
          code={code}
          title="The room is ready"
          detail="Browsers hold back sound until a page has been clicked once."
          action="Open the room"
          onAction={openRoom}
        />
      )}
      {replaced && (
        <Curtain
          code={code}
          title="Playing on another screen"
          detail="Someone opened this room somewhere else, so this screen has stopped."
          action="Play here instead"
          onAction={() => void takeBack()}
        />
      )}
    </div>
  );
}

type CurtainProps = {
  code: string;
  title: string;
  detail: string;
  action: string;
  onAction: () => void;
};

/** Covers the stage when it needs a click before it can play. */
function Curtain({ code, title, detail, action, onAction }: CurtainProps) {
  return (
    <div className="bg-booth fixed inset-0 z-10 grid place-items-center p-8 text-center">
      <div>
        <p className="font-display text-wipe text-6xl tracking-[0.08em]">{code}</p>
        <h1 className="lyric mt-4 text-4xl">{title}</h1>
        <p className="text-haze mx-auto mt-4 max-w-[38ch]">{detail}</p>
        <button
          type="button"
          autoFocus
          onClick={onAction}
          className="bg-wipe text-dusk mt-8 h-14 rounded-full px-8 text-lg font-extrabold"
        >
          {action}
        </button>
      </div>
    </div>
  );
}

type NoticeProps = { children: ReactNode; action?: string; onAction?: () => void };

/** A yellow bar above the ticker for things the room should know about. */
function Notice({ children, action, onAction }: NoticeProps) {
  return (
    <div
      role="alert"
      className="bg-wipe text-dusk border-dusk flex items-center gap-4 border-b-2 px-6 py-3 font-bold"
    >
      <p className="flex-1">{children}</p>
      {action && (
        <button
          type="button"
          onClick={onAction}
          className="bg-dusk h-10 shrink-0 rounded-full px-5 font-extrabold text-white"
        >
          {action}
        </button>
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

/**
 * What the screen shows between songs: how to join, as big as the room needs. After the last
 * song in the queue it makes room for that singer's score.
 */
function Invitation({ code, result }: { code: string; result: Result | null }) {
  return (
    <div className="bg-booth absolute inset-0 grid place-items-center overflow-hidden p-[4cqw]">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[5cqw] gap-y-[4cqh]">
        {result && (
          <div className="col-span-2">
            <ScoreCard result={result} />
          </div>
        )}
        <div>
          <h1
            className={`whitespace-nowrap ${result ? "text-[clamp(1.4rem,min(4.6cqw,8cqh),5rem)]" : "text-[clamp(1.6rem,min(6.2cqw,12cqh),6.5rem)]"}`}
          >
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
          <p
            className={`font-display text-wipe leading-[1.05] tracking-[0.1em] ${result ? "text-[clamp(2rem,min(6.5cqw,12cqh),7rem)]" : "text-[clamp(2.4rem,min(9cqw,17cqh),9.5rem)]"}`}
          >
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
          className={`rounded-[1.25rem] ${result ? "w-[min(24cqw,42cqh)]" : "w-[min(28cqw,52cqh)]"}`}
        />
      </div>
    </div>
  );
}
