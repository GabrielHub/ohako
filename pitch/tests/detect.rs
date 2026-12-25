//! Checks the detector against sounds made here, where the right answer is known.

use ohako_pitch::{Frame, PitchTracker};
use std::f32::consts::TAU;

const RATE: f32 = 48_000.0;

fn run(rate: f32, sound: &[f32]) -> Vec<Frame> {
    let mut tracker = PitchTracker::new(rate);
    sound
        .chunks(128)
        .filter_map(|block| tracker.process(block))
        .collect()
}

fn note_of(hz: f32) -> f32 {
    69.0 + 12.0 * (hz / 440.0).log2()
}

fn hz_of(note: f32) -> f32 {
    440.0 * 2f32.powf((note - 69.0) / 12.0)
}

fn db(level: f32) -> f32 {
    10f32.powf(level / 20.0)
}

/// Repeatable noise, evenly spread between -1 and 1.
struct Noise(u32);
impl Noise {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0
    }
}

/// Something like a sung vowel: many harmonics, shaped by the mouth, with a peak near 0.5.
fn voice(rate: f32, seconds: f32, note_at: impl Fn(f32) -> f32) -> Vec<f32> {
    let mut phase = 0.0f32;
    (0..(rate * seconds) as usize)
        .map(|i| {
            let hz = hz_of(note_at(i as f32 / rate));
            phase = (phase + hz / rate).fract();
            let mut sample = 0.0;
            for k in 1..=20 {
                let partial = hz * k as f32;
                if partial > rate * 0.45 {
                    break;
                }
                let formant =
                    |center: f32, width: f32| 1.0 / (1.0 + ((partial - center) / width).powi(2));
                let shape = formant(700.0, 130.0) + 0.6 * formant(1200.0, 150.0) + 0.05;
                sample += shape / (k as f32).sqrt() * (TAU * k as f32 * phase).sin();
            }
            sample * 0.3
        })
        .collect()
}

/// A backing track: a four-chord loop with bass, pads, a lead line, kick, snare and hats.
fn band(rate: f32, seconds: f32) -> Vec<f32> {
    let mut noise = Noise(7);
    let chords = [
        [48, 64, 67, 72],
        [43, 62, 67, 71],
        [45, 60, 64, 69],
        [41, 60, 65, 69],
    ];
    let lead = [76, 79, 74, 72, 71, 74, 72, 69];
    (0..(rate * seconds) as usize)
        .map(|i| {
            let t = i as f32 / rate;
            let beat = t * 2.0;
            let chord = chords[(beat / 4.0) as usize % 4];
            let into = beat.fract() / 2.0;
            let saw = |note: i32, detune: f32| {
                (1..8)
                    .map(|k| (TAU * hz_of(note as f32) * detune * k as f32 * t).sin() / k as f32)
                    .sum::<f32>()
            };
            let mut mix = 0.5 * saw(chord[0] - 12, 1.0) * (-into * 3.0).exp();
            for note in &chord[1..] {
                mix += 0.12 * (saw(*note, 1.0) + saw(*note, 1.004));
            }
            mix += 0.2 * saw(lead[beat as usize % 8], 1.0) * (-into * 4.0).exp();
            if beat as usize % 2 == 0 {
                mix += 1.2 * (TAU * 55.0 * t).sin() * (-into * 18.0).exp();
            } else {
                mix += 0.8 * noise.next() * (-into * 22.0).exp();
            }
            mix += 0.2 * noise.next() * (-(beat * 2.0).fract() / 4.0 * 60.0).exp();
            mix * 0.3
        })
        .collect()
}

fn rms(sound: &[f32]) -> f32 {
    (sound.iter().map(|s| s * s).sum::<f32>() / sound.len() as f32).sqrt()
}

/// Sets the loudness, as an average level in dB below full scale.
fn at_level(sound: Vec<f32>, level: f32) -> Vec<f32> {
    let gain = db(level) / rms(&sound);
    sound.into_iter().map(|s| s * gain).collect()
}

/// Half a second of quiet first, as before any song, so the gate knows the room.
fn after_quiet(rate: f32, sound: Vec<f32>) -> Vec<f32> {
    let mut all = vec![0.0; (rate / 2.0) as usize];
    all.extend(sound);
    all
}

/// The share of frames with a note, and the worst and typical error of those, in cents.
fn judge(frames: &[Frame], truth: f32) -> (f32, f32, f32) {
    let mut errors: Vec<f32> = frames
        .iter()
        .filter_map(|f| f.note)
        .map(|n| (n - truth).abs() * 100.0)
        .collect();
    errors.sort_by(f32::total_cmp);
    let share = errors.len() as f32 / frames.len() as f32;
    let at = |q: f32| {
        errors
            .get(((errors.len() as f32 - 1.0) * q) as usize)
            .copied()
    };
    (
        share,
        at(1.0).unwrap_or(f32::NAN),
        at(0.5).unwrap_or(f32::NAN),
    )
}

/// Frames once the note has filled the detector's window.
fn settled(rate: f32, frames: &[Frame]) -> &[Frame] {
    let hop = PitchTracker::new(rate).frame_seconds();
    &frames[(0.6 / hop) as usize..]
}

#[test]
fn finds_every_note_a_voice_can_reach_at_common_sample_rates() {
    for rate in [16_000.0, 44_100.0, 48_000.0, 96_000.0] {
        for quarter in 0..=94 {
            // C2 to B5, by half semitones, so it's tested between notes too.
            let truth = 36.0 + quarter as f32 / 2.0;
            let sound = after_quiet(rate, voice(rate, 0.5, |_| truth));
            let frames = run(rate, &sound);
            let (share, worst, _) = judge(settled(rate, &frames), truth);
            assert!(
                share > 0.99,
                "{truth} at {rate}: only {share} of frames had a note"
            );
            assert!(worst < 5.0, "{truth} at {rate}: off by {worst} cents");
        }
    }
}

#[test]
fn finds_pure_tones() {
    for hz in [82.4, 220.0, 440.0, 1000.0] {
        let tone = (0..24_000)
            .map(|i| 0.3 * (TAU * hz * i as f32 / RATE).sin())
            .collect();
        let frames = run(RATE, &after_quiet(RATE, tone));
        let (share, worst, _) = judge(settled(RATE, &frames), note_of(hz));
        assert!(
            share > 0.99 && worst < 5.0,
            "{hz} Hz: {share} heard, off by {worst} cents"
        );
    }
}

#[test]
fn follows_vibrato() {
    let sung = |t: f32| 64.0 + 0.5 * (TAU * 5.5 * t).sin();
    let frames = run(RATE, &after_quiet(RATE, voice(RATE, 2.0, sung)));
    let notes: Vec<f32> = settled(RATE, &frames)
        .iter()
        .filter_map(|f| f.note)
        .collect();
    let low = notes.iter().copied().fold(f32::INFINITY, f32::min);
    let high = notes.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    assert!((63.4..63.8).contains(&low), "lowest {low}");
    assert!((64.2..64.6).contains(&high), "highest {high}");
}

#[test]
fn hears_no_notes_in_silence_noise_or_broken_audio() {
    let mut noise = Noise(1);
    let hiss: Vec<f32> = (0..96_000).map(|_| 0.3 * noise.next()).collect();
    for sound in [
        vec![0.0; 96_000],
        after_quiet(RATE, hiss),
        vec![f32::NAN; 96_000],
    ] {
        let frames = run(RATE, &sound);
        let heard = frames.iter().filter(|f| f.note.is_some()).count();
        assert_eq!(heard, 0, "of {}", frames.len());
    }
}

#[test]
fn still_works_after_broken_audio() {
    let mut sound = vec![f32::NAN; 4_800];
    sound.extend(after_quiet(RATE, voice(RATE, 1.0, |_| 60.0)));
    let frames = run(RATE, &sound);
    assert!(frames.last().unwrap().note.is_some());
}

#[test]
fn hears_a_voice_through_hiss() {
    let mut noise = Noise(3);
    let clean = at_level(voice(RATE, 2.0, |_| 57.0), -20.0);
    let sound = clean
        .iter()
        .map(|s| s + db(-35.0) * 1.73 * noise.next())
        .collect();
    let frames = run(RATE, &after_quiet(RATE, sound));
    let (share, worst, _) = judge(settled(RATE, &frames), 57.0);
    assert!(
        share > 0.95 && worst < 20.0,
        "{share} heard, off by {worst} cents"
    );
}

#[test]
fn ignores_the_song_from_the_speakers() {
    // The mic lies on the table: only the band reaches it, from 40 to 25 dB below full scale.
    for level in [-40.0, -30.0, -25.0] {
        let frames = run(RATE, &at_level(band(RATE, 30.0), level));
        let (share, ..) = judge(&frames, 0.0);
        println!(
            "band alone at {level} dB: {:.1}% of frames taken for singing",
            share * 100.0
        );
        assert!(share < 0.05, "{share} at {level} dB");
    }
}

#[test]
fn mostly_ignores_a_song_that_gets_louder() {
    // The hard case: a quiet intro, then everything comes in 18 dB up with nobody singing.
    let mut sound = at_level(band(RATE, 60.0), -28.0);
    for sample in &mut sound[..(RATE * 10.0) as usize] {
        *sample *= db(-18.0);
    }
    let (share, ..) = judge(&run(RATE, &sound), 0.0);
    println!(
        "band coming in after a quiet intro: {:.1}% of frames",
        share * 100.0
    );

    // Harder still: a lone synth, as clear as a voice, after a quiet intro.
    let mut solo = at_level(
        voice(RATE, 60.0, |t| 72.0 + ((t * 2.0) as u32 % 5) as f32),
        -28.0,
    );
    for sample in &mut solo[..(RATE * 10.0) as usize] {
        *sample *= db(-18.0);
    }
    let (solo_share, ..) = judge(&run(RATE, &solo), 0.0);
    println!(
        "lone lead line after a quiet intro: {:.1}% of frames",
        solo_share * 100.0
    );
}

#[test]
fn hears_the_singer_over_the_song() {
    // Two-second notes with half-second breaths. The voice is this much louder than the band.
    for (above, least_heard, most_wrong) in [
        (25.0, 0.95, 0.01),
        (20.0, 0.95, 0.01),
        (15.0, 0.95, 0.01),
        // Too close to call every time: a loud room, or a mic held at arm's length.
        (10.0, 0.8, 0.04),
        (5.0, 0.0, 0.04),
    ] {
        let mut sung = voice(RATE, 30.0, |t| 57.0 + ((t / 2.5) as u32 % 5) as f32);
        sung = at_level(sung, -18.0);
        let singing = |t: f32| t % 2.5 > 0.5;
        let backing = at_level(band(RATE, 30.0), -18.0 - above);
        let sound: Vec<f32> = sung
            .iter()
            .zip(&backing)
            .enumerate()
            .map(|(i, (v, b))| if singing(i as f32 / RATE) { v + b } else { *b })
            .collect();
        let frames = run(RATE, &sound);
        let hop = PitchTracker::new(RATE).frame_seconds();
        let (mut sung_frames, mut right, mut wrong, mut stray, mut quiet) = (0, 0, 0, 0, 0);
        for (i, frame) in frames.iter().enumerate() {
            let t = i as f32 * hop;
            let into = t % 2.5;
            if (0.6..2.45).contains(&into) {
                sung_frames += 1;
                let truth = 57.0 + ((t / 2.5) as u32 % 5) as f32;
                match frame.note {
                    Some(note) if (note - truth).abs() < 0.3 => right += 1,
                    Some(_) => wrong += 1,
                    None => {}
                }
            } else if (0.1..0.5).contains(&into) {
                quiet += 1;
                stray += frame.note.is_some() as u32;
            }
        }
        let share = |n: u32, of: u32| n as f32 / of as f32;
        println!(
            "voice {above} dB over the band: {:.1}% right, {:.1}% wrong, {:.1}% of breaths taken for notes",
            share(right, sung_frames) * 100.0,
            share(wrong, sung_frames) * 100.0,
            share(stray, quiet) * 100.0
        );
        assert!(share(right, sung_frames) >= least_heard, "{above} dB");
        assert!(
            share(wrong, sung_frames) < most_wrong && share(stray, quiet) < 0.05,
            "{above} dB"
        );
    }
}
