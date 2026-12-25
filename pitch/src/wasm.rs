//! What the audio worklet calls. It writes samples to `input`, calls `process`, and reads the
//! frame from `output`. Each mic gets its own copy of the module, so one tracker is enough.

use crate::{Frame, PitchTracker};

const BLOCK: usize = 128;

static mut TRACKER: Option<PitchTracker> = None;
static mut INPUT: [f32; BLOCK] = [0.0; BLOCK];
static mut OUTPUT: [f32; 2] = [0.0; 2];

// SAFETY, for every block below: WebAssembly without threads runs one call at a time, and none
// of these functions calls another, so no two references to the statics exist at once.

/// Gets ready for audio at this rate. Returns the seconds between frames.
#[unsafe(no_mangle)]
pub extern "C" fn start(sample_rate: f32) -> f32 {
    let tracker = PitchTracker::new(sample_rate);
    let seconds = tracker.frame_seconds();
    unsafe { *&raw mut TRACKER = Some(tracker) };
    seconds
}

#[unsafe(no_mangle)]
pub extern "C" fn input() -> *mut f32 {
    (&raw mut INPUT).cast()
}

#[unsafe(no_mangle)]
pub extern "C" fn output() -> *const f32 {
    (&raw const OUTPUT).cast()
}

/// Analyzes the first `length` samples of `input`. Returns true when `output` holds a new
/// frame: the note (0 for none) and the level.
#[unsafe(no_mangle)]
pub extern "C" fn process(length: usize) -> bool {
    let (tracker, input, output) = unsafe {
        (
            &mut *&raw mut TRACKER,
            &*&raw const INPUT,
            &mut *&raw mut OUTPUT,
        )
    };
    let Some(tracker) = tracker else { return false };
    match tracker.process(&input[..length.min(BLOCK)]) {
        Some(Frame { note, level }) => {
            *output = [note.unwrap_or(0.0), level];
            true
        }
        None => false,
    }
}
