import { useMutation } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { MicEngine, type InputDevice, type MicSlot } from "../audio/engine";
import type { Room } from "../lib/room";

type Selection = [string | null, string | null];

const SLOTS = [0, 1] as const;
const NONE: Selection = [null, null];
const SAVED_KEY = "ohako.mics";
const ON_KEY = "ohako.micsOn";

function loadSaved(): Selection {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(SAVED_KEY) ?? "null");
    if (Array.isArray(saved)) {
      const pick = (value: unknown) => (typeof value === "string" ? value : null);
      return [pick(saved[0]), pick(saved[1])];
    }
  } catch {
    // Nothing saved, or storage is unavailable.
  }
  return NONE;
}

function save(selection: Selection) {
  try {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify(selection));
  } catch {
    // The choice just won't be remembered.
  }
}

/** Whether the mics were on before this tab was reloaded. */
export function micsWereOn(): boolean {
  try {
    return window.sessionStorage.getItem(ON_KEY) === "yes";
  } catch {
    return false;
  }
}

function rememberOn(on: boolean) {
  try {
    if (on) window.sessionStorage.setItem(ON_KEY, "yes");
    else window.sessionStorage.removeItem(ON_KEY);
  } catch {
    // After a reload the mics need turning on by hand.
  }
}

function explain(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") {
    return "Microphone access is blocked. Allow it in the site settings next to the address bar, then try again.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "That microphone isn't connected. Plug it in and pick it again.";
  }
  if (name === "NotReadableError") {
    return "Another app is using that microphone. Close it and pick the mic again.";
  }
  return error instanceof Error ? error.message : "The microphone couldn't be started.";
}

function withSlot(selection: Selection, slot: MicSlot, value: string | null): Selection {
  const next: Selection = [...selection];
  next[slot] = value;
  return next;
}

/**
 * Owns the mic engine on the host screen: which mics are live, and keeping them on the
 * room's sound. `hosting` is false while another screen is playing the room.
 */
export function useMics(code: string, room: Room, hosting: boolean) {
  const { mix } = room;
  const muted = room.micsMuted === true;
  const engine = useMemo(() => new MicEngine(), []);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  /** How many picked mics are still opening. */
  const [opening, setOpening] = useState(0);
  const [devices, setDevices] = useState<InputDevice[]>([]);
  /** The mics the host picked. They stay picked while unplugged, so they can come back. */
  const [wanted, setWanted] = useState<Selection>(NONE);
  /** The mics that are connected right now. */
  const [live, setLive] = useState<Selection>(NONE);
  const [error, setError] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const setMicCount = useMutation(api.rooms.setMicCount);
  // Mirror the state above for the async handlers below, which must see the latest.
  const wantedRef = useRef<Selection>(NONE);
  const liveRef = useRef<Selection>(NONE);

  useEffect(() => {
    engine.applyMix(mix, muted);
  }, [engine, mix, muted]);

  const want = useCallback((next: Selection) => {
    wantedRef.current = next;
    setWanted(next);
  }, []);

  const markLive = useCallback((slot: MicSlot, deviceId: string | null) => {
    liveRef.current = withSlot(liveRef.current, slot, deviceId);
    setLive(liveRef.current);
  }, []);

  useEffect(() => {
    engine.onLost((slot) => markLive(slot, null));
    return () => {
      engine.onLost(null);
      void engine.stop();
    };
  }, [engine, markLive]);

  // Phones show a note when no mic is live.
  const liveCount = live.filter(Boolean).length;
  useEffect(() => {
    if (hosting) void setMicCount({ code, count: liveCount });
  }, [code, hosting, liveCount, setMicCount]);

  /** Makes a slot's live mic match the one that's wanted. Returns whether it worked. */
  const connect = useCallback(
    async (slot: MicSlot): Promise<boolean> => {
      const deviceId = wantedRef.current[slot];
      try {
        await engine.setInput(slot, deviceId);
        markLive(slot, deviceId);
        return true;
      } catch (cause) {
        markLive(slot, null);
        setError(explain(cause));
        return false;
      } finally {
        setLatencyMs(engine.latencyMs());
      }
    },
    [engine, markLive],
  );

  /** Connects a mic because the host asked for it, just now or by turning the mics on. */
  const connectAsked = useCallback(
    async (slot: MicSlot) => {
      const deviceId = wantedRef.current[slot];
      if (await connect(slot)) return;
      // Unpick it so picking it again is a change the list reports. It stays saved.
      if (wantedRef.current[slot] === deviceId) want(withSlot(wantedRef.current, slot, null));
    },
    [connect, want],
  );

  /** The host picked a mic, or picked none. */
  const choose = useCallback(
    async (slot: MicSlot, deviceId: string | null) => {
      setError(null);
      want(withSlot(wantedRef.current, slot, deviceId));
      save(wantedRef.current);
      setOpening((n) => n + 1);
      await connectAsked(slot);
      setOpening((n) => n - 1);
    },
    [connectAsked, want],
  );

  const turnOn = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await engine.start();
      const inputs = await engine.listInputs({ ask: true });
      setDevices(inputs);
      // Only mics the host has picked before go live. Guessing could put a laptop's own mic
      // through the speakers beside it, which howls.
      const known = (id: string | null) =>
        id !== null && inputs.some((d) => d.deviceId === id) ? id : null;
      const saved = loadSaved();
      want([known(saved[0]), known(saved[1])]);
      for (const slot of SLOTS) await connectAsked(slot);
      setOn(true);
      rememberOn(true);
    } catch (cause) {
      setError(explain(cause));
      await engine.stop();
    } finally {
      setBusy(false);
    }
  }, [engine, connectAsked, want]);

  /** `remember` when it's not the host's choice, so the mics can come back later. */
  const turnOff = useCallback(
    async ({ remember = false } = {}) => {
      setOn(false);
      if (!remember) rememberOn(false);
      await engine.stop();
      liveRef.current = NONE;
      setLive(NONE);
      want(NONE);
      setLatencyMs(null);
    },
    [engine, want],
  );

  // Mics get plugged in and pulled out mid-party. One that comes back reconnects by itself.
  useEffect(() => {
    if (!on) return;
    let again: number | undefined;
    const refresh = async (lastTry = false) => {
      const inputs = await engine.listInputs();
      setDevices(inputs);
      for (const slot of SLOTS) {
        const deviceId = wantedRef.current[slot];
        const present = inputs.some((d) => d.deviceId === deviceId);
        if (present && liveRef.current[slot] === null) {
          if (await connect(slot)) setError(null);
          else if (!lastTry) {
            // A mic can be listed a moment before it's ready to open.
            window.clearTimeout(again);
            again = window.setTimeout(() => void refresh(true), 2000);
          }
        } else if (!present && liveRef.current[slot] !== null) {
          await engine.setInput(slot, null);
          markLive(slot, null);
        }
      }
    };
    const onChange = () => void refresh();
    navigator.mediaDevices.addEventListener("devicechange", onChange);
    return () => {
      window.clearTimeout(again);
      navigator.mediaDevices.removeEventListener("devicechange", onChange);
    };
  }, [on, engine, connect, markLive]);

  // The browser can stop all sound, for example when the computer sleeps.
  useEffect(() => {
    if (!on) return;
    const wake = () => engine.wake();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [on, engine]);

  // The reported delay settles a moment after audio starts flowing.
  useEffect(() => {
    if (!on) return;
    const timer = window.setInterval(() => setLatencyMs(engine.latencyMs()), 2000);
    return () => window.clearInterval(timer);
  }, [on, engine]);

  /** Mics that were picked but aren't connected. */
  const missing =
    on && !busy && opening === 0 ? SLOTS.filter((slot) => wanted[slot] && !live[slot]) : [];

  return {
    engine,
    on,
    busy,
    devices,
    wanted,
    live,
    missing,
    error,
    latencyMs,
    turnOn,
    turnOff,
    choose,
  };
}

export type Mics = ReturnType<typeof useMics>;
