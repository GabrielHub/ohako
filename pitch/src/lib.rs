//! Works out which note a mic is hearing, about 90 times a second.
//!
//! The method is YIN (de Cheveigné and Kawahara, 2002): compare the signal with itself shifted
//! by every plausible period, and take the shortest shift where the two nearly match. It runs
//! on a copy of the signal reduced to about 12 kHz, which keeps every harmonic that matters for
//! a voice and makes the comparison cheap enough for the audio thread.
//!
//! Nothing here allocates memory. Everything lives in fixed-size arrays inside `PitchTracker`.

mod filter;
mod gate;
#[cfg(target_arch = "wasm32")]
mod wasm;

use filter::Biquad;
use gate::Gate;

/// The lowest and highest notes a voice is expected to reach: about C2 to C6.
const LOWEST_HZ: f32 = 64.0;
const HIGHEST_HZ: f32 = 1100.0;

const WORKING_RATE: f32 = 12_000.0;
/// Samples compared at each shift, at the working rate. About 43 ms.
const WINDOW: usize = 512;
/// New samples between one answer and the next, at the working rate. About 11 ms.
const HOP: usize = 128;
/// Room for the longest period at any working rate `new` can pick.
const MAX_LAG: usize = 288;
const SPAN: usize = WINDOW + MAX_LAG;

/// How far from a perfect match (0) still counts as a note. Unpitched sound sits near 1.
const MISMATCH_LIMIT: f32 = 0.15;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Frame {
    /// The note as a MIDI number with cents as the fraction: 69.0 is A4, 69.5 is 50 cents
    /// sharp. `None` when the sound is too quiet or too unclear to call.
    pub note: Option<f32>,
    /// Loudness in dB below full scale.
    pub level: f32,
}

pub struct PitchTracker {
    /// Input samples per working sample.
    step: usize,
    rate: f32,
    min_lag: usize,
    max_lag: usize,
    anti_alias: [Biquad; 2],
    rumble: Biquad,
    skipped: usize,
    /// The latest `SPAN` working samples, oldest first, and how many of the next hop are in.
    signal: [f32; SPAN],
    incoming: [f32; HOP],
    waiting: usize,
    mismatch: [f32; MAX_LAG + 1],
    gate: Gate,
}

impl PitchTracker {
    pub fn new(sample_rate: f32) -> Self {
        let step = (sample_rate / WORKING_RATE).round().max(1.0);
        let rate = sample_rate / step;
        let cutoff = (rate * 0.3).min(sample_rate * 0.45);
        PitchTracker {
            step: step as usize,
            rate,
            min_lag: (rate / HIGHEST_HZ) as usize,
            max_lag: ((rate / LOWEST_HZ) as usize + 1).min(MAX_LAG - 1),
            // Two in a row with these Q values make a fourth-order Butterworth.
            anti_alias: [
                Biquad::low_pass(cutoff, 0.541, sample_rate),
                Biquad::low_pass(cutoff, 1.307, sample_rate),
            ],
            rumble: Biquad::high_pass(60.0, 0.707, rate),
            skipped: 0,
            signal: [0.0; SPAN],
            incoming: [0.0; HOP],
            waiting: 0,
            mismatch: [0.0; MAX_LAG + 1],
            gate: Gate::new(HOP as f32 / rate),
        }
    }

    /// Seconds between frames.
    pub fn frame_seconds(&self) -> f32 {
        HOP as f32 / self.rate
    }

    /// Takes the next stretch of audio. Returns a frame when enough has arrived for one. Feed
    /// it 128 samples or fewer at a time, as the browser does, so no frame is passed over.
    pub fn process(&mut self, input: &[f32]) -> Option<Frame> {
        let mut frame = None;
        for &sample in input {
            // A broken driver can send NaN, which would stick in the filters forever.
            let sample = if sample.is_finite() { sample } else { 0.0 };
            let [first, second] = &mut self.anti_alias;
            let smooth = second.run(first.run(sample));
            self.skipped += 1;
            if self.skipped < self.step {
                continue;
            }
            self.skipped = 0;
            self.incoming[self.waiting] = self.rumble.run(smooth);
            self.waiting += 1;
            if self.waiting == HOP {
                self.waiting = 0;
                self.signal.copy_within(HOP.., 0);
                self.signal[SPAN - HOP..].copy_from_slice(&self.incoming);
                frame = Some(self.analyze());
            }
        }
        frame
    }

    fn analyze(&mut self) -> Frame {
        let recent = &self.signal[SPAN - WINDOW..];
        let power = recent.iter().map(|s| s * s).sum::<f32>() / WINDOW as f32;
        let level = 10.0 * power.max(1e-12).log10();
        let loud = self.gate.is_open(level);

        let note = if loud { self.period() } else { None }
            .map(|lag| 69.0 + 12.0 * (self.rate / lag / 440.0).log2());
        Frame { note, level }
    }

    /// The signal's period in working samples, if it has a clear one.
    fn period(&mut self) -> Option<f32> {
        // Only the newest samples matter, so shorter periods than the longest leave some out.
        let signal = &self.signal[SPAN - WINDOW - self.max_lag - 1..];
        let window = &signal[..WINDOW];
        for lag in 1..=self.max_lag + 1 {
            let shifted = &signal[lag..lag + WINDOW];
            self.mismatch[lag] = squared_distance(window, shifted);
        }

        // Each mismatch is judged against the average of those at shorter shifts, so a tiny
        // shift, where any signal resembles itself, doesn't look like a match.
        let mut total = 0.0;
        let mut best = (0, f32::INFINITY);
        for lag in 1..=self.max_lag {
            total += self.mismatch[lag];
            if lag < self.min_lag || total <= 0.0 {
                continue;
            }
            let relative = self.mismatch[lag] * lag as f32 / total;
            if relative < best.1 {
                best = (lag, relative);
            } else if best.1 < MISMATCH_LIMIT {
                // Past the bottom of the first good match. Later ones are the same note's
                // multiples, which would read as an octave or more too low.
                break;
            }
        }

        let (lag, relative) = best;
        (relative < MISMATCH_LIMIT).then(|| self.refine(lag))
    }

    /// Finds the bottom of the dip between samples by fitting a parabola to it.
    fn refine(&self, lag: usize) -> f32 {
        let (before, at, after) = (
            self.mismatch[lag - 1],
            self.mismatch[lag],
            self.mismatch[lag + 1],
        );
        let curve = before - 2.0 * at + after;
        if curve <= 0.0 {
            return lag as f32;
        }
        lag as f32 + (0.5 * (before - after) / curve).clamp(-1.0, 1.0)
    }
}

/// Summed in eight lanes, which the compiler can turn into SIMD instructions.
fn squared_distance(a: &[f32], b: &[f32]) -> f32 {
    let mut lanes = [0.0f32; 8];
    for (a, b) in a.as_chunks::<8>().0.iter().zip(b.as_chunks::<8>().0) {
        for i in 0..8 {
            let difference = a[i] - b[i];
            lanes[i] += difference * difference;
        }
    }
    lanes.iter().sum()
}
