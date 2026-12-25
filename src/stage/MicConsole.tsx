import { Mic, MicOff } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import type { MicEngine, MicSlot } from "../audio/engine";
import { Fader } from "../components/Fader";
import { SoundControls } from "../components/SoundControls";
import { useSetMix } from "../lib/controls";
import type { Room } from "../lib/room";
import type { Mics } from "./useMics";
import type { SingingScores } from "./useSinging";

type MicConsoleProps = {
  code: string;
  room: Room;
  mics: Mics;
  scores: SingingScores;
};

/** The host's sound desk: pick the mics, watch their levels, shape the sound. */
export function MicConsole({ code, room, mics, scores }: MicConsoleProps) {
  const setMix = useSetMix(code);

  if (!mics.on) {
    return (
      <div className="grid content-start gap-4 p-5">
        <h2 className="text-lg font-extrabold">Mics</h2>
        <button
          type="button"
          onClick={() => void mics.turnOn()}
          disabled={mics.busy}
          className="bg-wipe text-dusk flex h-12 items-center justify-center gap-2 rounded-full px-6 font-extrabold disabled:opacity-60"
        >
          <Mic aria-hidden="true" size={20} strokeWidth={2.5} />
          {mics.busy ? "Starting the mics" : "Turn on the mics"}
        </button>
        {mics.error && (
          <p role="alert" className="text-wipe text-sm font-bold">
            {mics.error}
          </p>
        )}
        <p className="text-haze text-sm">
          Plug the mics into this computer first. Your voice comes out of its speakers with the
          music, so keep the mics pointed away from them.
        </p>
        <p className="text-haze text-sm">
          Wired speakers work best. Bluetooth speakers add a delay you'll hear.
        </p>
      </div>
    );
  }

  return (
    <div className="grid content-start gap-6 p-5">
      <MicStrip
        slot={0}
        name="Mic 1"
        color="wipe"
        mics={mics}
        level={room.mix.mic1}
        onLevel={(mic1) => setMix({ mic1 })}
      />
      <MicStrip
        slot={1}
        name="Mic 2"
        color="duet"
        mics={mics}
        level={room.mix.mic2}
        onLevel={(mic2) => setMix({ mic2 })}
      />
      {mics.error ? (
        <p role="alert" className="text-wipe text-sm font-bold">
          {mics.error}
        </p>
      ) : (
        !mics.wanted.some(Boolean) && (
          <p className="text-wipe text-sm font-bold">Pick your mic from the list under Mic 1.</p>
        )
      )}
      {mics.live.some(Boolean) && <Delay ms={mics.latencyMs} />}

      <ScoreSwitch scores={scores} />

      <div className="border-dusk border-t-2 pt-6">
        <SoundControls room={room} code={code} />
      </div>

      <button
        type="button"
        onClick={() => void mics.turnOff()}
        className="text-haze flex h-10 items-center gap-2 text-sm font-bold underline decoration-2 underline-offset-4 hover:text-white"
      >
        <MicOff aria-hidden="true" size={16} strokeWidth={2.5} />
        Turn off the mics
      </button>
    </div>
  );
}

function ScoreSwitch({ scores: { on, turn } }: { scores: SingingScores }) {
  return (
    <div className="border-dusk grid gap-2 border-t-2 pt-6">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => turn(!on)}
        className="flex h-11 items-center justify-between gap-3 font-extrabold"
      >
        Singing scores
        <span
          aria-hidden="true"
          className={`flex h-7 w-12 items-center rounded-full px-1 ${on ? "bg-wipe justify-end" : "bg-dusk justify-start"}`}
        >
          <span className={`size-5 rounded-full ${on ? "bg-dusk" : "bg-haze"}`} />
        </span>
      </button>
      <p className="text-haze text-sm">
        Scores the voice by itself: clean notes, steady notes and range. Apps can't hear YouTube, so
        it doesn't know the tune.
      </p>
    </div>
  );
}

type MicStripProps = {
  slot: MicSlot;
  name: string;
  color: "wipe" | "duet";
  mics: Mics;
  level: number;
  onLevel: (value: number) => void;
};

function MicStrip({ slot, name, color, mics, level, onLevel }: MicStripProps) {
  const selectId = useId();
  const chosen = mics.wanted[slot];
  const other = mics.wanted[slot === 0 ? 1 : 0];
  const live = mics.live[slot] !== null;
  const unplugged = chosen !== null && !mics.devices.some((d) => d.deviceId === chosen);

  return (
    <section aria-label={name} className="grid content-start gap-2">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className={`size-3 rounded-full ${color === "wipe" ? "bg-wipe" : "bg-duet"}`}
        />
        <label htmlFor={selectId} className="font-extrabold">
          {name}
        </label>
      </div>
      <select
        id={selectId}
        value={chosen ?? ""}
        onChange={(event) => void mics.choose(slot, event.target.value || null)}
        className="bg-dusk h-11 w-full rounded-lg px-3 text-sm font-bold text-white"
      >
        <option value="">Not connected</option>
        {unplugged && <option value={chosen}>Unplugged, waiting for it</option>}
        {mics.devices.map((device) => (
          <option
            key={device.deviceId}
            value={device.deviceId}
            disabled={device.deviceId === other}
          >
            {device.label}
          </option>
        ))}
      </select>
      <Meter engine={mics.engine} slot={slot} color={color} live={live} />
      <Fader label="Level" color={color} value={level} disabled={!live} onChange={onLevel} />
    </section>
  );
}

type MeterProps = { engine: MicEngine; slot: MicSlot; color: "wipe" | "duet"; live: boolean };

/** A level meter. Drawn straight to the DOM each frame, so it never re-renders React. */
function Meter({ engine, slot, color, live }: MeterProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const clipRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!live) {
      if (barRef.current) barRef.current.style.transform = "scaleX(0)";
      if (clipRef.current) clipRef.current.style.opacity = "0";
      return;
    }
    let frame = 0;
    let shown = 0;
    let clippedUntil = 0;
    const draw = (time: number) => {
      const peak = engine.level(slot);
      // -60 dB to 0 dB across the bar, which is how loudness is heard.
      const decibels = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
      const target = Math.min(1, Math.max(0, (decibels + 60) / 60));
      shown = target > shown ? target : Math.max(target, shown - 0.02);
      if (peak >= 0.98) clippedUntil = time + 900;
      if (barRef.current) barRef.current.style.transform = `scaleX(${shown})`;
      if (clipRef.current) clipRef.current.style.opacity = time < clippedUntil ? "1" : "0";
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [engine, slot, live]);

  return (
    <div className="flex items-center gap-3">
      <div className="bg-dusk h-3 flex-1 overflow-hidden rounded-full" aria-hidden="true">
        <div
          ref={barRef}
          className={`h-full origin-left rounded-full ${color === "wipe" ? "bg-wipe" : "bg-duet"}`}
          style={{ transform: "scaleX(0)" }}
        />
      </div>
      <span ref={clipRef} className="text-xs font-extrabold" style={{ opacity: 0 }}>
        Too loud
      </span>
    </div>
  );
}

function Delay({ ms }: { ms: number | null }) {
  if (ms === null) return null;
  const verdict =
    ms <= 30
      ? "You shouldn't notice it."
      : ms <= 55
        ? "Slight. A little reverb hides it."
        : "Enough to hear. Wired speakers and closing other audio apps help.";
  return (
    <div>
      <p className="font-extrabold">
        Delay about <span className="tabular-nums">{ms}</span> ms
      </p>
      <p className="text-haze text-sm">
        {verdict} This is the part the browser can see; speakers, TVs and wireless mics add their
        own.
      </p>
    </div>
  );
}
