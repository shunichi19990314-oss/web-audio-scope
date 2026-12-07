import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeRms,
  computePeak,
  computeDcOffset,
  zeroCrossingFrequency,
  dominantFrequency,
  toDbfs,
  detectClipping,
  formatFrequency,
  formatDbfs,
  downsample,
  samplesToCSV,
  makeSineWave,
  makeSquareWave,
  makeNoise,
  applyGain,
} from "../audio.js";

test("computeRms of a constant and of silence", () => {
  assert.equal(computeRms(new Float32Array([0.5, -0.5, 0.5, -0.5])), 0.5);
  assert.equal(computeRms(new Float32Array(8)), 0);
  assert.equal(computeRms(new Float32Array(0)), 0);
});

test("computeRms of a sine wave is amplitude / sqrt(2)", () => {
  const sine = makeSineWave(440, 48000, 0.1, 0.5);
  assert.ok(Math.abs(computeRms(sine) - 0.5 / Math.SQRT2) < 0.002);
});

test("computePeak and computeDcOffset", () => {
  const peak = computePeak(new Float32Array([-0.2, 0.8, -0.9, 0.1]));
  assert.ok(Math.abs(peak - 0.9) < 1e-6); // Float32 storage rounds 0.9
  assert.equal(computePeak(new Float32Array(0)), 0);
  assert.equal(computeDcOffset(new Float32Array([0.5, 0.5, 0.5, 0.5])), 0.5);
  assert.equal(computeDcOffset(new Float32Array([1, -1])), 0);
});

test("zeroCrossingFrequency recovers a sine frequency", () => {
  const sine = makeSineWave(440, 48000, 0.1, 0.5);
  const freq = zeroCrossingFrequency(sine, 48000);
  assert.ok(freq !== null && Math.abs(freq - 440) < 10, `got ${freq}`);
});

test("zeroCrossingFrequency returns null for silence and DC", () => {
  assert.equal(zeroCrossingFrequency(new Float32Array(4800), 48000), null);
  assert.equal(zeroCrossingFrequency(new Float32Array(4800).fill(0.5), 48000), null);
  assert.equal(zeroCrossingFrequency(new Float32Array([0.1]), 48000), null);
});

test("dominantFrequency finds the peak bin and ignores DC", () => {
  const mags = new Float32Array([100, 2, 3, 50, 1]);
  assert.equal(dominantFrequency(mags, 48000, 1024), (3 * 48000) / 1024);
  assert.equal(dominantFrequency(new Float32Array([100, 0, 0]), 48000, 1024), null);
  assert.equal(dominantFrequency(new Float32Array(0), 48000, 1024), null);
});

test("toDbfs converts amplitude to dBFS", () => {
  assert.equal(toDbfs(1), 0);
  assert.ok(Math.abs(toDbfs(0.5) - (-6.0206)) < 0.001);
  assert.equal(toDbfs(0), -Infinity);
});

test("detectClipping flags samples at or above the threshold", () => {
  assert.equal(detectClipping(new Float32Array([0.5, 0.99])), true);
  assert.equal(detectClipping(new Float32Array([0.5, 0.98])), false);
  assert.equal(detectClipping(new Float32Array([0.5, 0.98]), 0.9), true);
  assert.equal(detectClipping(new Float32Array(0)), false);
});

test("formatFrequency and formatDbfs", () => {
  assert.equal(formatFrequency(440), "440 Hz");
  assert.equal(formatFrequency(1250), "1.25 kHz");
  assert.equal(formatFrequency(null), "—");
  assert.equal(formatDbfs(-12.34), "-12.3 dBFS");
  assert.equal(formatDbfs(-Infinity), "-∞ dBFS");
  assert.equal(formatDbfs(null), "—");
});

test("downsample keeps short arrays and strides long ones", () => {
  const short = new Float32Array([1, 2, 3]);
  assert.equal(downsample(short, 10), short);
  const long = Float32Array.from({ length: 100 }, (_, i) => i);
  const down = downsample(long, 10);
  assert.equal(down.length, 10);
  assert.equal(down[0], 0);
  assert.equal(down[9], 90);
  assert.equal(downsample(long, 0).length, 0);
});

test("samplesToCSV writes time and amplitude rows", () => {
  const csv = samplesToCSV(new Float32Array([0.5, -0.25]), 2);
  assert.equal(csv, "time_s,amplitude\n0.000000,0.500000\n0.500000,-0.250000\n");
});

test("makeSineWave and makeSquareWave have the right shape", () => {
  const sine = makeSineWave(1000, 8000, 0.01, 0.5);
  assert.equal(sine.length, 80);
  assert.equal(sine[0], 0);
  assert.ok(Math.abs(sine[2] - 0.5) < 0.01); // quarter period at 1kHz/8kHz
  const square = makeSquareWave(1000, 8000, 0.01, 0.5);
  assert.equal(square[0], 0.5);
  assert.equal(square[5], -0.5); // sin(2π·5/8) < 0, past the half-period mark
  const noise = makeNoise(8000, 0.01, 0.5);
  assert.equal(noise.length, 80);
  assert.ok([...noise].every((v) => v >= -0.5 && v <= 0.5));
});

test("applyGain scales and clamps to [-1, 1]", () => {
  assert.deepEqual([...applyGain(new Float32Array([0.5, -0.5]), 2)], [1, -1]);
  assert.deepEqual([...applyGain(new Float32Array([0.25]), 2)], [0.5]);
});
