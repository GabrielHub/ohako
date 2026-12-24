import { useCallback, useState } from "react";

const MOST = 60;

function load(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/**
 * The songs added from this phone. Names can't tell people apart: two guests can share one,
 * and changing yours doesn't rename the songs you've already added.
 */
export function useMySongs(code: string) {
  const key = `ohako.songs.${code}`;
  const [ids, setIds] = useState<string[]>(() => load(key));

  const remember = useCallback(
    (songId: string) => {
      setIds((previous) => {
        const next = [songId, ...previous.filter((id) => id !== songId)].slice(0, MOST);
        try {
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
          // They're remembered until the page closes.
        }
        return next;
      });
    },
    [key],
  );

  return { ids, remember };
}
