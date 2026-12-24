import { useEffect, useId, useRef, useState, type CSSProperties } from "react";

type FaderProps = {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  /** Text for the current value, shown at the right of the label. */
  format?: (value: number) => string;
  color?: "wipe" | "duet" | "white";
  disabled?: boolean;
  onChange: (value: number) => void;
};

const SEND_EVERY_MS = 120;

const COLORS = {
  wipe: "var(--color-wipe)",
  duet: "var(--color-duet)",
  white: "#fff",
};

/**
 * A slider that follows the finger immediately but only reports a few times a second,
 * because every report is a write that goes to every screen in the room.
 */
export function Fader({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  format = (v) => String(Math.round(v)),
  color = "wipe",
  disabled,
  onChange,
}: FaderProps) {
  const id = useId();
  const [draft, setDraft] = useState<number | null>(null);
  const pending = useRef<number | null>(null);
  const timer = useRef<number | null>(null);
  const settle = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      if (settle.current !== null) window.clearTimeout(settle.current);
    };
  }, []);

  function flush() {
    timer.current = null;
    if (pending.current === null) return;
    onChangeRef.current(pending.current);
    pending.current = null;
  }

  function handleInput(next: number) {
    setDraft(next);
    pending.current = next;
    if (timer.current === null) timer.current = window.setTimeout(flush, SEND_EVERY_MS);
    // Hold the local value briefly after the last move so the fader doesn't jump back
    // while the final write is still on its way round.
    if (settle.current !== null) window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => setDraft(null), 700);
  }

  const shown = draft ?? value;
  const fill = ((shown - min) / (max - min)) * 100;
  const style = { "--fill": `${fill}%`, "--fader-color": COLORS[color] } as CSSProperties;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-bold">
          {label}
        </label>
        <span className="text-haze text-sm tabular-nums">{format(shown)}</span>
      </div>
      <input
        id={id}
        type="range"
        className="fader block"
        style={style}
        min={min}
        max={max}
        step={step}
        value={shown}
        disabled={disabled}
        onChange={(event) => handleInput(Number(event.target.value))}
      />
    </div>
  );
}
