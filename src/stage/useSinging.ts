import { useCallback, useEffect, useMemo, useState } from "react";
import { Singing, type MicScore } from "../audio/singing";
import type { Room, Song } from "../lib/room";
import type { Mics } from "./useMics";

/** What the last singer got. Kept on this screen only, and only until the next song starts. */
export type Result = { singer: string; scores: MicScore[] };

const OFF_KEY = "ohako.scoresOff";

function loadOn(): boolean {
  try {
    return window.localStorage.getItem(OFF_KEY) !== "yes";
  } catch {
    return true;
  }
}

function saveOn(on: boolean) {
  try {
    if (on) window.localStorage.removeItem(OFF_KEY);
    else window.localStorage.setItem(OFF_KEY, "yes");
  } catch {
    // The choice lasts until this page is closed.
  }
}

/** Scores whoever is singing, and holds the result for the handover to the next singer. */
export function useSinging(mics: Mics, room: Room, current: Song | null, hosting: boolean) {
  const { engine } = mics;
  const singing = useMemo(() => new Singing(engine), [engine]);
  const [on, setOn] = useState(loadOn);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    engine.setListening(on);
  }, [engine, on]);

  const live = on && mics.live.some(Boolean);
  useEffect(() => {
    if (!live) return;
    // The ribbon polls every frame it draws. This keeps count when the page isn't showing.
    const timer = window.setInterval(() => singing.poll(), 200);
    return () => window.clearInterval(timer);
  }, [singing, live]);

  const counting = room.status === "playing" && room.micsMuted !== true;
  useEffect(() => {
    singing.count(counting);
  }, [singing, counting]);

  // One performance runs from the end of the handover to the end of the song. Starting the
  // song over starts the score over.
  const singer = current?.singer ?? null;
  const take =
    on && hosting && current && room.status !== "ready"
      ? `${current._id} ${room.restartCount}`
      : null;
  useEffect(() => {
    if (take === null || singer === null) return;
    singing.begin();
    return () => {
      singing.poll();
      const scores = singing.scores();
      setResult(scores.length > 0 ? { singer, scores } : null);
    };
  }, [singing, take, singer]);

  // A result left up in an empty room is old news once someone adds a song.
  const empty = current === null;
  useEffect(() => {
    if (empty) return () => setResult(null);
  }, [empty]);

  const turn = useCallback((next: boolean) => {
    saveOn(next);
    setOn(next);
    setResult(null);
  }, []);

  return { singing, on, live, result: on && hosting && take === null ? result : null, turn };
}

export type SingingScores = ReturnType<typeof useSinging>;
