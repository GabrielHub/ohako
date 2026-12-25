import { useEffect, useRef } from "react";
import { noteName } from "../audio/score";
import { HISTORY_SECONDS, MIC_SLOTS, type Singing } from "../audio/singing";
import type { Mics } from "./useMics";

type PitchRibbonProps = { singing: Singing; live: Mics["live"] };

/** Never zoomed in closer than an octave, so a held note looks held. */
const LEAST_SPAN = 12;
/** Where the view rests before anyone sings: around middle C. */
const REST = 60;

/**
 * The last few seconds of singing as a line that rises and falls with the voice, over faint
 * lines a semitone apart. It shows what was sung, not what should have been: the app can't
 * hear the song. Drawn straight to a canvas each frame, so it never re-renders React.
 */
export function PitchRibbon({ singing, live }: PitchRibbonProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [first, second] = live;

  useEffect(() => {
    const canvas = canvasRef.current;
    const pen = canvas?.getContext("2d");
    if (!canvas || !pen) return;
    const theme = getComputedStyle(canvas);
    const colors = [theme.getPropertyValue("--color-wipe"), theme.getPropertyValue("--color-duet")];
    const line = theme.getPropertyValue("--color-screen");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const connected = MIC_SLOTS.filter((slot) => (slot === 0 ? first : second) !== null);

    let frame = 0;
    let middle = REST;
    let span = LEAST_SPAN;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      singing.poll();

      const scale = window.devicePixelRatio || 1;
      const { clientWidth: width, clientHeight: height } = canvas;
      const [pixelWidth, pixelHeight] = [Math.round(width * scale), Math.round(height * scale)];
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, width, height);

      // Ease the view towards whatever range is on screen.
      let low = Infinity;
      let high = -Infinity;
      for (const slot of connected) {
        for (const { note } of singing.recent(slot)) {
          if (note === null) continue;
          low = Math.min(low, note);
          high = Math.max(high, note);
        }
      }
      if (low <= high) {
        middle += ((low + high) / 2 - middle) * 0.08;
        span += (Math.max(LEAST_SPAN, high - low + 4) - span) * 0.08;
      }
      const y = (note: number) => height / 2 - ((note - middle) / span) * height;

      pen.lineWidth = 1;
      pen.strokeStyle = line;
      pen.beginPath();
      for (let n = Math.ceil(middle - span / 2); n <= middle + span / 2; n++) {
        pen.moveTo(0, y(n));
        pen.lineTo(width, y(n));
      }
      pen.stroke();

      const labelWidth = 76 * connected.length;
      const reach = width - labelWidth - 12;
      pen.lineCap = "round";
      connected.forEach((slot, place) => {
        const frames = singing.recent(slot);
        const newest = frames.at(-1);
        if (!newest) return;
        pen.strokeStyle = colors[slot] ?? "#fff";
        pen.fillStyle = colors[slot] ?? "#fff";
        // With reduced motion the line stays put and is drawn over from the left, like a
        // heart monitor, instead of sliding past.
        const x = (index: number) => {
          const age = (newest.index - index) * newest.seconds;
          if (!still.matches) return reach * (1 - age / HISTORY_SECONDS);
          return reach * (((index * newest.seconds) % HISTORY_SECONDS) / HISTORY_SECONDS);
        };
        for (let i = 1; i < frames.length; i++) {
          const from = frames[i - 1];
          const to = frames[i];
          if (!from || !to || from.note === null || to.note === null) continue;
          if (Math.abs(to.note - from.note) > 1 || x(to.index) < x(from.index)) continue;
          // Louder is thicker, from 3 to 11 pixels.
          pen.lineWidth = Math.min(11, Math.max(3, (to.level + 50) / 4));
          pen.beginPath();
          pen.moveTo(x(from.index), y(from.note));
          pen.lineTo(x(to.index), y(to.note));
          pen.stroke();
        }
        if (newest.note !== null) {
          pen.font = `1.75rem ${theme.getPropertyValue("--font-display")}`;
          pen.textBaseline = "middle";
          pen.fillText(noteName(newest.note), width - labelWidth + 76 * place, height / 2);
        }
      });
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [singing, first, second]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="border-booth block h-[clamp(3.5rem,9vh,5.5rem)] w-full border-t-2"
    />
  );
}
