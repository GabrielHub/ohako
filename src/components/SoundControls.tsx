import { Mic, MicOff } from "lucide-react";
import { PRESETS } from "../audio/presets";
import { useSetMicsMuted, useSetMix, useSetMusicVolume } from "../lib/controls";
import type { Room } from "../lib/room";
import { Fader } from "./Fader";

type SoundControlsProps = {
  room: Room;
  code: string;
  /** Show a level fader for each mic. The host screen puts those beside each mic instead. */
  trims?: boolean;
};

const decibels = (value: number) => `${value > 0 ? "+" : ""}${Math.round(value)} dB`;
const milliseconds = (value: number) => `${Math.round(value)} ms`;

/** The faders for music, mic levels and effects. Used on the host screen and on phones. */
export function SoundControls({ room, code, trims }: SoundControlsProps) {
  const setMix = useSetMix(code);
  const setMusicVolume = useSetMusicVolume(code);
  const setMicsMuted = useSetMicsMuted(code);
  const muted = room.micsMuted === true;
  const { mix } = room;
  const custom = (patch: Partial<Room["mix"]>) => setMix({ ...patch, preset: "custom" });

  return (
    <div className="grid gap-8">
      {(room.micCount > 0 || muted) && (
        <button
          type="button"
          onClick={() => setMicsMuted(!muted)}
          className={`flex h-12 items-center justify-center gap-2 rounded-full px-5 font-extrabold ${
            muted ? "bg-wipe text-dusk" : "bg-dusk hover:bg-dusk/70 text-white"
          }`}
        >
          {muted ? (
            <Mic aria-hidden="true" size={20} strokeWidth={2.5} />
          ) : (
            <MicOff aria-hidden="true" size={20} strokeWidth={2.5} />
          )}
          {muted ? "Unmute the mics" : "Mute the mics"}
        </button>
      )}

      <section aria-label="Levels" className="grid content-start gap-1">
        <Fader label="Music" color="white" value={room.musicVolume} onChange={setMusicVolume} />
        <Fader
          label={trims ? "Both mics" : "Mics"}
          value={mix.micVolume}
          onChange={(micVolume) => setMix({ micVolume })}
        />
        {trims && (
          <>
            <Fader label="Mic 1" value={mix.mic1} onChange={(mic1) => setMix({ mic1 })} />
            <Fader
              label="Mic 2"
              color="duet"
              value={mix.mic2}
              onChange={(mic2) => setMix({ mic2 })}
            />
          </>
        )}
      </section>

      <section aria-label="Effect" className="grid content-start gap-1">
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Mic sound">
          {PRESETS.map((preset) => {
            const selected = mix.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  setMix({
                    preset: preset.id,
                    reverb: preset.reverb,
                    echo: preset.echo,
                    echoTime: preset.echoTime,
                    bass: preset.bass,
                    treble: preset.treble,
                  })
                }
                className={
                  selected
                    ? "bg-wipe text-dusk h-10 rounded-full px-4 text-sm font-extrabold"
                    : "bg-dusk hover:bg-dusk/70 h-10 rounded-full px-4 text-sm font-bold text-white"
                }
              >
                {preset.name}
              </button>
            );
          })}
        </div>
        <Fader label="Reverb" value={mix.reverb} onChange={(reverb) => custom({ reverb })} />
        <Fader label="Echo" value={mix.echo} onChange={(echo) => custom({ echo })} />
      </section>

      <section aria-label="Tone" className="grid content-start gap-1">
        <Fader
          label="Echo gap"
          min={60}
          max={600}
          step={10}
          format={milliseconds}
          value={mix.echoTime}
          onChange={(echoTime) => custom({ echoTime })}
        />
        <Fader
          label="Bass"
          min={-12}
          max={12}
          format={decibels}
          value={mix.bass}
          onChange={(bass) => custom({ bass })}
        />
        <Fader
          label="Treble"
          min={-12}
          max={12}
          format={decibels}
          value={mix.treble}
          onChange={(treble) => custom({ treble })}
        />
      </section>
    </div>
  );
}
