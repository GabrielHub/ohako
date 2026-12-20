import { useMutation } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { estimatePosition, type Room, type Song } from "../lib/room";
import { loadYouTubeApi, PlayerState, type YouTubePlayer } from "../lib/youtube";

// YouTube error codes that mean "this video will never play here": a bad id, a removed or
// private video, or an uploader who doesn't allow playback outside youtube.com.
const UNPLAYABLE = new Set([2, 100, 101, 150]);

/**
 * Drives the YouTube player on the host screen from the room's state, and reports back
 * what the player actually does (so pausing with YouTube's own controls reaches phones too).
 *
 * `active` stays false until the browser will allow sound, which takes one click.
 */
export function usePlayer(code: string, room: Room, current: Song | null, active: boolean) {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YouTubePlayer | null>(null);
  const [ready, setReady] = useState(false);
  /** The browser refused to start the video without a click. */
  const [blocked, setBlocked] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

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

      if (state === PlayerState.playing) {
        setBlocked(false);
        setProblem(null);
        if (room.status === "paused") {
          // A phone asked for a pause a moment ago and the player hadn't caught up: hold
          // the pause. Otherwise someone pressed play on the video itself: tell the room.
          if (Date.now() - pauseAskedAt.current < 1500) player?.pauseVideo();
          else void setPaused({ code, paused: false });
        }
        report();
      } else if (state === PlayerState.paused) {
        // Dragging the seek bar pauses for an instant; wait to see if it sticks.
        pauseTimer = window.setTimeout(() => {
          if (player?.getPlayerState() !== PlayerState.paused) return;
          report();
          const { code, room, setPaused } = latest.current;
          if (room.status === "playing") void setPaused({ code, paused: true });
        }, 600);
      } else if (state === PlayerState.ended) {
        if (current) void advance({ code, fromId: current._id, outcome: "done" });
      }
    };

    const onError = (errorCode: number) => {
      const { code, current, advance } = latest.current;
      if (!current) return;
      if (UNPLAYABLE.has(errorCode) && navigator.onLine) {
        void advance({ code, fromId: current._id, outcome: "failed" });
      } else {
        setProblem("This video stopped loading. Check the connection, or skip it from a phone.");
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
        if (!cancelled) setProblem(error instanceof Error ? error.message : "YouTube didn't load.");
      });

    const heartbeat = window.setInterval(() => {
      if (player && playerRef.current && player.getPlayerState() === PlayerState.playing) report();
    }, 15000);

    return () => {
      cancelled = true;
      window.clearInterval(heartbeat);
      if (pauseTimer !== null) window.clearTimeout(pauseTimer);
      playerRef.current = null;
      setReady(false);
      try {
        player?.destroy();
      } catch {
        // The iframe may already be gone.
      }
      host.replaceChildren();
    };
  }, [active]);

  // Load the current song whenever it changes.
  const currentId = current?._id ?? null;
  const videoId = current?.videoId ?? null;
  useEffect(() => {
    const player = playerRef.current;
    if (!ready || !player) return;
    setProblem(null);
    if (!videoId) {
      player.stopVideo();
      return;
    }

    // After a reload in the middle of a song, pick up roughly where the room had got to.
    let startSeconds = 0;
    if (!resumedOnce.current) {
      const { room } = latest.current;
      const position = estimatePosition(room, Date.now());
      const duration = room.progress?.duration ?? 0;
      if (position !== null && position > 8 && position < duration - 8) startSeconds = position;
    }
    resumedOnce.current = true;

    player.loadVideoById({ videoId, startSeconds });
    player.setVolume(latest.current.room.musicVolume);

    const check = window.setTimeout(() => {
      const state = player.getPlayerState();
      if (state === PlayerState.unstarted || state === PlayerState.cued) setBlocked(true);
    }, 4000);
    return () => window.clearTimeout(check);
  }, [ready, currentId, videoId]);

  // Follow play and pause from phones.
  useEffect(() => {
    const player = playerRef.current;
    if (!ready || !player || !currentId) return;
    const state = player.getPlayerState();
    if (room.status === "paused" && state !== PlayerState.paused) {
      pauseAskedAt.current = Date.now();
      player.pauseVideo();
    } else if (
      room.status === "playing" &&
      (state === PlayerState.paused || state === PlayerState.cued)
    ) {
      player.playVideo();
    }
  }, [ready, room.status, currentId]);

  // "Start over" from a phone.
  const restartSeen = useRef(room.restartCount);
  useEffect(() => {
    if (room.restartCount === restartSeen.current) return;
    restartSeen.current = room.restartCount;
    const player = playerRef.current;
    if (!ready || !player || !currentId) return;
    player.seekTo(0, true);
    player.playVideo();
  }, [ready, room.restartCount, currentId]);

  useEffect(() => {
    if (ready) playerRef.current?.setVolume(room.musicVolume);
  }, [ready, room.musicVolume]);

  /** Starts playback from a click, for when the browser blocked it. */
  function unblock() {
    setBlocked(false);
    playerRef.current?.playVideo();
  }

  return { hostRef, ready, blocked, problem, unblock };
}
