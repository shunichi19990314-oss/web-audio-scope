// Pure signal-analysis helpers for web-audio-scope.
// No DOM or Web Audio dependencies, so this module is unit-testable in Node.

/**
 * Root-mean-square level of a Float32Array of samples in [-1, 1].
 * Returns 0 for an empty array.
 */
export function computeRms(samples) {
  if (!samples || samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

/** Largest absolute sample value. Returns 0 for an empty array. */
export function computePeak(samples) {
  if (!samples || samples.length === 0) return 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i]);
    if (v > peak) peak = v;
  }
  return peak;
}

/** Mean (DC offset) of the samples. Returns 0 for an empty array. */
export function computeDcOffset(samples) {
  if (!samples || samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i];
  return sum / samples.length;
}

/**
 * Frequency estimate (Hz) from the zero-crossing rate of a roughly
 * periodic signal. Returns null when there are too few crossings to
 * trust (silence, DC, or fewer than 2 crossings).
 */
export function zeroCrossingFrequency(samples, sampleRate) {
  if (!samples || samples.length < 2 || !sampleRate || sampleRate <= 0) return null;
  let crossings = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    if ((a < 0 && b >= 0) || (a > 0 && b <= 0)) crossings++;
  }
  if (crossings < 2) return null;
  const durationSeconds = samples.length / sampleRate;
  // Two zero crossings per cycle.
  return crossings / 2 / durationSeconds;
}

/**
 * Dominant frequency (Hz) from an FFT magnitude array (as returned by
 * AnalyserNode.getFloatFrequencyData, converted to linear magnitudes, or
 * by getByteFrequencyData). `fftSize` is the FFT size that produced the
 * bins; bin spacing is sampleRate / fftSize. Ignores the DC bin.
 * Returns null for an empty array or when every bin is zero.
 */
export function dominantFrequency(magnitudes, sampleRate, fftSize) {
  if (!magnitudes || magnitudes.length === 0 || !sampleRate || sampleRate <= 0 || !fftSize || fftSize <= 0) return null;
  let bestIndex = -1;
  let bestValue = 0;
  for (let i = 1; i < magnitudes.length; i++) {
    if (magnitudes[i] > bestValue) {
      bestValue = magnitudes[i];
      bestIndex = i;
    }
  }
  if (bestIndex < 0) return null;
  return (bestIndex * sampleRate) / fftSize;
}

/** Linear amplitude (0..1) to decibels relative to full scale. -Infinity at 0. */
export function toDbfs(value) {
  if (!value || value <= 0) return -Infinity;
  return 20 * Math.log10(value);
}

/** True when any sample reaches or exceeds the clipping threshold (default 0.99). */
export function detectClipping(samples, threshold = 0.99) {
  if (!samples) return false;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= threshold) return true;
  }
  return false;
}

/** Human-readable frequency: "440 Hz", "1.25 kHz", "12.5 kHz". */
export function formatFrequency(hz) {
  if (hz == null || !Number.isFinite(hz)) return "—";
  if (hz < 1000) return `${Math.round(hz)} Hz`;
  return `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)} kHz`;
}

/** Human-readable level: "-12.3 dBFS" or "-∞ dBFS". */
export function formatDbfs(db) {
  if (db === -Infinity) return "-∞ dBFS";
  if (db == null || !Number.isFinite(db)) return "—";
  return `${db.toFixed(1)} dBFS`;
}

/**
 * Evenly downsample to at most `targetLength` points (min/max pair per
 * bucket is overkill for a scope trace; plain stride keeps the shape).
 * Returns the original array when it is already short enough.
 */
export function downsample(samples, targetLength) {
  if (!samples) return new Float32Array(0);
  if (targetLength <= 0) return new Float32Array(0);
  if (samples.length <= targetLength) return samples;
  const out = new Float32Array(targetLength);
  const step = samples.length / targetLength;
  for (let i = 0; i < targetLength; i++) {
    out[i] = samples[Math.floor(i * step)];
  }
  return out;
}

/** CSV text: "time_s,amplitude" rows for the given samples. */
export function samplesToCSV(samples, sampleRate) {
  const lines = ["time_s,amplitude"];
  for (let i = 0; i < samples.length; i++) {
    lines.push(`${(i / sampleRate).toFixed(6)},${samples[i].toFixed(6)}`);
  }
  return lines.join("\n") + "\n";
}

/**
 * Generate a sine wave of `seconds` at `frequency` Hz.
 * `amplitude` is the peak (default 0.5). Phase starts at 0.
 */
export function makeSineWave(frequency, sampleRate, seconds, amplitude = 0.5) {
  const count = Math.max(0, Math.floor(seconds * sampleRate));
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / sampleRate);
  }
  return out;
}

/** Generate a square wave (sign of sine) of `seconds` at `frequency` Hz. */
export function makeSquareWave(frequency, sampleRate, seconds, amplitude = 0.5) {
  const count = Math.max(0, Math.floor(seconds * sampleRate));
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = amplitude * (Math.sin((2 * Math.PI * frequency * i) / sampleRate) >= 0 ? 1 : -1);
  }
  return out;
}

/** Generate white noise of `seconds` (uniform in [-amplitude, amplitude]). */
export function makeNoise(sampleRate, seconds, amplitude = 0.5) {
  const count = Math.max(0, Math.floor(seconds * sampleRate));
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = (Math.random() * 2 - 1) * amplitude;
  }
  return out;
}

/**
 * Apply a gain factor, clamping the result to [-1, 1] (soft-clip guard).
 * Returns a new array.
 */
export function applyGain(samples, gain) {
  if (!samples) return new Float32Array(0);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] * gain;
    out[i] = v > 1 ? 1 : v < -1 ? -1 : v;
  }
  return out;
}
