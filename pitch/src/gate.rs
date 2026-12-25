//! Tells a singer from the song leaking out of the speakers into their mic.
//!
//! A voice at the mic is much louder than speakers across the room, and singers breathe. So the
//! quietest the mic has been lately is taken as the room, and only sound well above it counts.

/// Quieter than this is never singing, even in a silent room.
const QUIETEST: f32 = -45.0;
/// How far above the room a voice has to be, in dB.
const ABOVE_ROOM: f32 = 12.0;
/// The room is the quietest moment of the last one to two of these.
const MEMORY_SECONDS: f32 = 8.0;
/// Evens the level out, so the gap between two drum hits doesn't pass for a quiet room.
const SMOOTHING_SECONDS: f32 = 0.15;

pub struct Gate {
    smoothing: f32,
    memory_frames: u32,
    level: Option<f32>,
    quietest: f32,
    quietest_before: f32,
    frames: u32,
}

impl Gate {
    pub fn new(frame_seconds: f32) -> Self {
        Gate {
            smoothing: 1.0 - (-frame_seconds / SMOOTHING_SECONDS).exp(),
            memory_frames: (MEMORY_SECONDS / frame_seconds) as u32,
            level: None,
            quietest: f32::INFINITY,
            quietest_before: f32::INFINITY,
            frames: 0,
        }
    }

    /// Takes the level of the next frame, in dB, and says whether it's loud enough to be singing.
    pub fn is_open(&mut self, level: f32) -> bool {
        let before = self.level.unwrap_or(level);
        let smooth = before + (level - before) * self.smoothing;
        self.level = Some(smooth);

        self.quietest = self.quietest.min(smooth);
        self.frames += 1;
        let room = self.quietest.min(self.quietest_before);
        if self.frames >= self.memory_frames {
            self.frames = 0;
            self.quietest_before = self.quietest;
            self.quietest = smooth;
        }
        level > QUIETEST && level > room + ABOVE_ROOM
    }
}
