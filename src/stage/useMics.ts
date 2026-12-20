import { useMutation } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { MicEngine, type InputDevice, type MicSlot } from "../audio/engine";
import type { Room } from "../lib/room";

type Selection = [string | null, string | null];

const SAVED_KEY = "ohako.mics";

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
  return [null, null];
}

function save(selection: Selection) {
  try {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify(selection));
  } catch {
    // The choice just won't be remembered.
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

/** Owns the mic engine on the host screen: which mics are live, and keeping them on the room's sound. */
export function useMics(code: string, mix: Room["mix"]) {
  const engine = useMemo(() => new MicEngine(), []);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [devices, setDevices] = useState<InputDevice[]>([]);
  const [selected, setSelected] = useState<Selection>([null, null]);
  const [error, setError] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const setMicCount = useMutation(api.rooms.setMicCount);
  // Mirrors `selected` for the async handlers below, which must see the latest choice.
  const selectedRef = useRef<Selection>([null, null]);

  useEffect(() => {
    engine.applyMix(mix);
  }, [engine, mix]);

  useEffect(() => {
    return () => void engine.stop();
  }, [engine]);

  // Phones show a note when no mic is live.
  const liveCount = selected.filter(Boolean).length;
  useEffect(() => {
    void setMicCount({ code, count: liveCount });
  }, [code, liveCount, setMicCount]);

  const choose = useCallback(
    async (slot: MicSlot, deviceId: string | null) => {
      try {
        await engine.setInput(slot, deviceId);
        setError(null);
      } catch (cause) {
        setError(explain(cause));
        deviceId = null;
        await engine.setInput(slot, null).catch(() => {});
      }
      const next: Selection = [...selectedRef.current];
      next[slot] = deviceId;
      selectedRef.current = next;
      setSelected(next);
      save(next);
      setLatencyMs(engine.latencyMs());
    },
    [engine],
  );

  const turnOn = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await engine.start();
      const inputs = await engine.listInputs({ ask: true });
      setDevices(inputs);
      const known = (id: string | null) => id !== null && inputs.some((d) => d.deviceId === id);
      const saved = loadSaved();
      const first = known(saved[0]) ? saved[0] : (inputs[0]?.deviceId ?? null);
      const second = known(saved[1]) && saved[1] !== first ? saved[1] : null;
      await choose(0, first);
      await choose(1, second);
      setOn(true);
    } catch (cause) {
      setError(explain(cause));
      await engine.stop();
    } finally {
      setBusy(false);
    }
  }, [engine, choose]);

  const turnOff = useCallback(async () => {
    await engine.stop();
    selectedRef.current = [null, null];
    setSelected([null, null]);
    setOn(false);
    setLatencyMs(null);
  }, [engine]);

  // Mics get plugged in and pulled out mid-party.
  useEffect(() => {
    if (!on) return;
    const refresh = async () => {
      const inputs = await engine.listInputs();
      setDevices(inputs);
      for (const slot of [0, 1] as const) {
        const id = selectedRef.current[slot];
        if (id !== null && !inputs.some((d) => d.deviceId === id)) await choose(slot, null);
      }
    };
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    return () => navigator.mediaDevices.removeEventListener("devicechange", refresh);
  }, [on, engine, choose]);

  // The reported delay settles a moment after audio starts flowing.
  useEffect(() => {
    if (!on) return;
    const timer = window.setInterval(() => setLatencyMs(engine.latencyMs()), 2000);
    return () => window.clearInterval(timer);
  }, [on, engine]);

  return { engine, on, busy, devices, selected, error, latencyMs, turnOn, turnOff, choose };
}

export type Mics = ReturnType<typeof useMics>;
