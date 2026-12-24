import { useMutation } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { resumePosition, type Room, type Song } from "../lib/room";
import { loadYouTubeApi, PlayerState, type YouTubePlayer } from "../lib/youtube";

// YouTube error codes that mean "this video will never play here": a bad id, a removed or
// private video, or an uploader who doesn't allow playback outside youtube.com.
const UNPLAYABLE = new Set([2, 100, 101, 150]);

const BLOCKED_AFTER_MS = 4000;
const STUCK_AFTER_MS = 12000;
const FAILED_NOTICE_MS = 12000;

const POSITION_KEY = "ohako.position";

/** Where the video had got to, kept on this computer so a reload can pick it up exactly. */
function savePosition(songId: string, position: number) {
  try {
    window.localStorage.setItem(POSITION_KEY, JSON.stringify({ songId, position }));
  } catch {
    // The room's own record is up to 15 seconds behind, which will do.
  }
}

function savedPosition(songId: string): number | null {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(POSITION_KEY) ?? "null");
    if (saved && typeof saved === "object" && "songId" in saved && "position" in saved) {
      if (saved.songId === songId && typeof saved.position === "number") return saved.position;
    }
  } catch {
    // Nothing saved, or storage is unavailable.
  }
  return null;
}

type Trouble =
  /** The browser refused to start the video without a click. */
  | { kind: "blocked" }
  /** The video stopped arriving, or YouTube itself didn't load. */
  | { kind: "stuck"; message: string };

/**
 * Drives the YouTube player on the host screen from the room's state, and reports back
 * what the player actually does (so pausing with YouTube's own controls reaches phones too).
 *
 * `active` stays false until the browser will allow sound, which takes one click, and while
 * another screen is playing the room.
 */
export function usePlayer(code: string, room: Room, current: Song | null, active: boolean) {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YouTubePlayer | null>(null);
  const [ready, setReady] = useState(false);
  /** Bumped to build the player again after YouTube failed to load. */
  const [attempt, setAttempt] = useState(0);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  /** The last song that wouldn't play, shown for a few seconds while the next one starts. */
  const [failed, setFailed] = useState<Song | null>(null);

  const advance = useMutation(api.playback.advance);
  const setPaused = useMutation(api.playback.setPaused);
  const reportProgress = useMutation(api.playback.reportProgress);

  // Player callbacks are registered once, so they read the latest state through a ref.
  const latest = useRef({ code, room, current, advance, setPaused, reportProgress });
  useEffect(() => {
    latest.current = { code, room, current, advance, setPaused, reportProgress };
  });
  const pauseAskedAt = useRef(0);
  const resumedOnce = useRef(false);
  /** The last position seen while playing, for reloading a video that got stuck. */
  const position = useRef(0);
  /** Since when the video has been expected to play and hasn't. */
  const waitingSince = useRef(0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !active) return;

    let cancelled = false;
    let player: YouTubePlayer | null = null;
    let pauseTimer: number | null = null;
    const mount = document.createElement("div");
    host.append(mount);

    const report = () => {
      const { code, current, reportProgress } = latest.current;
      if (!player || !current) return;
      const duration = player.getDuration();
      if (!duration) return;
      void reportProgress({
        code,
        songId: current._id,
        position: player.getCurrentTime(),
        duration,
      });
    };

    const onStateChange = (state: number) => {
      const { code, room, current, advance, setPaused } = latest.current;
      if (pauseTimer !== null) {
        window.clearTimeout(pauseTimer);
        pauseTimer = null;
      }
      if (!current) return;

      if (state === PlayerState.playing) {
        setTrouble(null);
        if (room.status === "paused") {
          // A phone asked for a pause a moment ago and the player hadn't caught up: hold
          // the pause. Otherwise someone pressed play on the video itself: tell the room.
          if (Date.now() - pauseAskedAt.current < 1500) player?.pauseVideo();
          else void setPaused({ code, songId: current._id, paused: false });
        }
        report();
      } else if (state === PlayerState.paused) {
        // Dragging the seek bar pauses for an instant; wait to see if it sticks.
        pauseTimer = window.setTimeout(() => {
          if (player?.getPlayerState() !== PlayerState.paused) return;
          report();
          const { room, setPaused } = latest.current;
          if (room.status === "playing") {
            void setPaused({ code, songId: current._id, paused: true });
          }
        }, 600);
      } else if (state === PlayerState.ended) {
        void advance({ code, fromId: current._id, outcome: "done" });
      }
    };

    const onError = (errorCode: number) => {
      const { code, current, advance } = latest.current;
      if (!current) return;
      if (UNPLAYABLE.has(errorCode) && navigator.onLine) {
        setFailed(current);
        void advance({ code, fromId: current._id, outcome: "failed" });
      } else {
        setTrouble({ kind: "stuck", message: "This video stopped loading." });
      }
    };

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return;
        player = new YT.Player(mount, {
          width: "100%",
          height: "100%",
          host: "https://www.youtube.com",
          playerVars: {
            autoplay: 1,
            controls: 1,
            disablekb: 1, // its shortcuts clash with the stage's: M would mute the song
            fs: 0, // the stage has its own full screen, which keeps the queue visible
            rel: 0,
            iv_load_policy: 3,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (cancelled) return;
              playerRef.current = player;
              setReady(true);
            },
            onStateChange: (event) => onStateChange(event.data),
            onError: (event) => onError(event.data),
          },
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "YouTube didn't load.";
        setTrouble({ kind: "stuck", message });
      });

    const heartbeat = window.setInterval(() => {
      if (player && playerRef.current && player.getPlayerState() === PlayerState.playing) report();
    }, 15000);

    // Clicking the video gives it the keyboard. Take it back so the stage's keys still work.
    const onBlur = () => {
      window.setTimeout(() => {
        const focused = document.activeElement;
        if (focused instanceof HTMLIFrameElement && host.contains(focused)) focused.blur();
      });
    };
    window.addEventListener("blur", onBlur);

    return () => {
      cancelled = true;
      window.clearInterval(heartbeat);
      window.removeEventListener("blur", onBlur);
      if (pauseTimer !== null) window.clearTimeout(pauseTimer);
      playerRef.current = null;
      resumedOnce.current = false;
      setReady(false);
      setTrouble(null);
      try {
        player?.destroy();
      } catch {
        // The iframe may already be gone.
      }
      host.replaceChildren();
    };
  }, [active, attempt]);

  // Load the current song whenever it changes.
  const currentId = current?._id ?? null;
  const videoId = current?.videoId ?? null;
  useEffect(() => {
    const player = playerRef.current;
    if (!ready || !player) return;
    setTrouble(null);
    if (!currentId || !videoId) {
      player.stopVideo();
      return;
    }

    // After a reload in the middle of a song, pick up where it stopped.
    const { room } = latest.current;
    let startSeconds = 0;
    if (!resumedOnce.current && room.status !== "ready") {
      startSeconds = resumePosition(savedPosition(currentId), room.progress?.position);
    }
    resumedOnce.current = true;
    position.current = startSeconds;

    // During the handover, and when paused, get the video ready without starting it.
    if (room.status === "playing") player.loadVideoById({ videoId, startSeconds });
    else player.cueVideoById({ videoId, startSeconds });
    player.unMute();
    player.setVolume(room.musicVolume);
  }, [ready, currentId, videoId]);

  // Follow play and pause from phones, and the end of the handover.
  useEffect(() => {
    const player = playerRef.current;
    if (!ready || !player || !currentId) return;
    const state = player.getPlayerState();
    if (room.status === "paused") {
      if (state === PlayerState.paused || state === PlayerState.cued) return;
      pauseAskedAt.current = Date.now();
      player.pauseVideo();
    } else if (room.status === "playing") {
      // A video paused before its first frame reports "unstarted", not "paused".
      if (state !== PlayerState.playing && state !== PlayerState.buffering) player.playVideo();
    }
  }, [ready, room.status, currentId]);

  // Watch the song play: remember where it is, and notice when it isn't getting anywhere.
  const shouldPlay = ready && currentId !== null && room.status === "playing";
  useEffect(() => {
    const player = playerRef.current;
    if (!shouldPlay || !player || !currentId) return;
    waitingSince.current = Date.now();
    const timer = window.setInterval(() => {
      const state = player.getPlayerState();
      if (state === PlayerState.playing) {
        waitingSince.current = Date.now();
        position.current = player.getCurrentTime();
        savePosition(currentId, position.current);
        return;
      }
      const waited = Date.now() - waitingSince.current;
      if (state === PlayerState.buffering) {
        if (waited > STUCK_AFTER_MS) {
          setTrouble({ kind: "stuck", message: "This video has stopped arriving." });
        }
      } else if (state === PlayerState.unstarted || state === PlayerState.cued) {
        if (waited > BLOCKED_AFTER_MS) setTrouble((was) => was ?? { kind: "blocked" });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [shouldPlay, currentId]);

  // "Start over" from a phone.
  const restartSeen = useRef(room.restartCount);
  useEffect(() => {
    if (room.restartCount === restartSeen.current) return;
    restartSeen.current = room.restartCount;
    const player = playerRef.current;
    if (!ready || !player || !currentId) return;
    position.current = 0;
    player.seekTo(0, true);
    player.playVideo();
  }, [ready, room.restartCount, currentId]);

  useEffect(() => {
    const player = playerRef.current;
    if (!ready || !player) return;
    if (room.musicVolume > 0) player.unMute();
    player.setVolume(room.musicVolume);
  }, [ready, room.musicVolume]);

  useEffect(() => {
    if (!failed) return;
    const timer = window.setTimeout(() => setFailed(null), FAILED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [failed]);

  /** Loads the video again from where it stopped. */
  const retry = useCallback(() => {
    setTrouble(null);
    waitingSince.current = Date.now();
    const player = playerRef.current;
    const { room, current } = latest.current;
    if (!player) setAttempt((n) => n + 1);
    else if (current && room.status === "playing") {
      player.loadVideoById({ videoId: current.videoId, startSeconds: position.current });
    }
  }, []);

  // A video that was loading when the internet dropped doesn't recover by itself.
  useEffect(() => {
    if (!active) return;
    const onOnline = () => {
      if (playerRef.current?.getPlayerState() !== PlayerState.playing) retry();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [active, retry]);

  /** Starts playback from a click, for when the browser blocked it. */
  const unblock = useCallback(() => {
    setTrouble(null);
    waitingSince.current = Date.now();
    playerRef.current?.playVideo();
  }, []);

  return { hostRef, trouble, failed, unblock, retry };
}
