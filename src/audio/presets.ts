export type Preset = {
  id: string;
  name: string;
  reverb: number;
  echo: number;
  echoTime: number;
  bass: number;
  treble: number;
};

/** Starting points for the mic sound. Moving any fader afterwards makes the sound "custom". */
export const PRESETS: Preset[] = [
  { id: "ktv", name: "KTV", reverb: 30, echo: 45, echoTime: 240, bass: 0, treble: 2 },
  { id: "dry", name: "Dry", reverb: 0, echo: 0, echoTime: 240, bass: 0, treble: 0 },
  { id: "room", name: "Room", reverb: 28, echo: 0, echoTime: 240, bass: 0, treble: 1 },
  { id: "hall", name: "Hall", reverb: 55, echo: 12, echoTime: 200, bass: -1, treble: 2 },
  { id: "arena", name: "Arena", reverb: 75, echo: 30, echoTime: 340, bass: -2, treble: 3 },
  { id: "slap", name: "Slapback", reverb: 10, echo: 50, echoTime: 110, bass: 1, treble: 1 },
];
