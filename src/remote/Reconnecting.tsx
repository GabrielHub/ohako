import { useConvexConnectionState } from "convex/react";
import { WifiOff } from "lucide-react";
import { useEffect, useState } from "react";

const DOWN_FOR_MS = 2000;
/** A phone waking up can hold a dead connection that still claims to be open. */
const UNANSWERED_FOR_MS = 6000;

/** True once this phone has been out of touch long enough to be worth saying. */
function useOutOfTouch(): boolean {
  const { isWebSocketConnected, timeOfOldestInflightRequest, inflightActions } =
    useConvexConnectionState();
  // A search waits on YouTube, which can be slow without anything being wrong here.
  const askedAt = inflightActions > 0 ? null : (timeOfOldestInflightRequest?.getTime() ?? null);
  const [out, setOut] = useState(false);

  useEffect(() => {
    let wait: number | null = null;
    if (!isWebSocketConnected) wait = DOWN_FOR_MS;
    else if (askedAt !== null) wait = Math.max(0, askedAt + UNANSWERED_FOR_MS - Date.now());
    if (wait === null) {
      const timer = window.setTimeout(() => setOut(false));
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => setOut(true), wait);
    return () => window.clearTimeout(timer);
  }, [isWebSocketConnected, askedAt]);

  return out;
}

export function Reconnecting() {
  const out = useOutOfTouch();
  return (
    <div role="status">
      {out && (
        <p className="bg-wipe text-dusk flex items-center justify-center gap-2 px-5 py-2 text-sm font-extrabold">
          <WifiOff aria-hidden="true" size={18} strokeWidth={2.5} />
          Reconnecting. Check your Wi-Fi.
        </p>
      )}
    </div>
  );
}
