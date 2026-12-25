use std::f32::consts::TAU;

/// A second-order filter, with the coefficients from Bristow-Johnson's Audio EQ Cookbook.
pub struct Biquad {
    b: [f32; 3],
    a: [f32; 2],
    state: [f32; 2],
}

impl Biquad {
    pub fn low_pass(cutoff: f32, q: f32, rate: f32) -> Self {
        let (sin, cos) = (TAU * cutoff / rate).sin_cos();
        let side = (1.0 - cos) / 2.0;
        Self::new([side, 1.0 - cos, side], sin, cos, q)
    }

    pub fn high_pass(cutoff: f32, q: f32, rate: f32) -> Self {
        let (sin, cos) = (TAU * cutoff / rate).sin_cos();
        let side = (1.0 + cos) / 2.0;
        Self::new([side, -1.0 - cos, side], sin, cos, q)
    }

    fn new(b: [f32; 3], sin: f32, cos: f32, q: f32) -> Self {
        let alpha = sin / (2.0 * q);
        let a0 = 1.0 + alpha;
        Biquad {
            b: b.map(|b| b / a0),
            a: [-2.0 * cos / a0, (1.0 - alpha) / a0],
            state: [0.0; 2],
        }
    }

    pub fn run(&mut self, input: f32) -> f32 {
        let output = self.b[0] * input + self.state[0];
        self.state[0] = self.b[1] * input - self.a[0] * output + self.state[1];
        self.state[1] = self.b[2] * input - self.a[1] * output;
        // Values this small are silence, and some processors are very slow at them.
        for state in &mut self.state {
            if state.abs() < 1e-20 {
                *state = 0.0;
            }
        }
        output
    }
}
