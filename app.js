// Web Audio Scope — browser oscilloscope + spectrum analyzer.
// Uses the Web Audio API (microphone or built-in oscillator) and the
// pure analysis helpers in audio.js. No dependencies, no server.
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
  samplesToCSV,
} from "./audio.js";

const $ = (id) => document.getElementById(id);
const scopeCanvas = $("scope");
const spectrumCanvas = $("spectrum");
const scopeCtx = scopeCanvas.getContext("2d");
const spectrumCtx = spectrumCanvas.getContext("2d");

const FFT_SIZE = 2048;
let audioCtx = null;
let analyser = null;
let sourceNode = null;
let stream = null;
let running = false;
let frozen = false;
let frozenTimeData = null;
let frozenFreqData = null;
let rafId = 0;

function ensureContext() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = 0.0;
  }
  return audioCtx;
}

function setRunningUI(on) {
  $("btn-stop").disabled = !on;
  $("btn-freeze").disabled = !on;
  $("btn-wav").disabled = !on;
  $("btn-csv").disabled = !on;
  $("btn-mic").disabled = on;
  $("btn-sim").disabled = on;
}

function disconnectSource() {
  if (sourceNode) {
    try { sourceNode.disconnect(); } catch { /* already gone */ }
    if (sourceNode.stop) { try { sourceNode.stop(); } catch { /* already stopped */ } }
    sourceNode = null;
  }
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
}

async function startMic() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    $("source-status").textContent = "Microphone is not available in this browser.";
    return;
  }
  try {
    ensureContext();
    await audioCtx.resume();
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
    sourceNode = audioCtx.createMediaStreamSource(stream);
    sourceNode.connect(analyser);
    running = true;
    $("source-status").textContent = "Microphone live.";
    $("sim-controls").hidden = true;
    setRunningUI(true);
    loop();
  } catch (err) {
    $("source-status").textContent = `Microphone failed: ${err.message || err}`;
  }
}

function startSimulator() {
  ensureContext();
  void audioCtx.resume();
  disconnectSource();
  const osc = audioCtx.createOscillator();
  osc.type = $("waveform").value;
  osc.frequency.value = Number($("freq").value);
  const gain = audioCtx.createGain();
  gain.gain.value = Number($("sim-gain").value) / 100;
  osc.connect(gain);
  gain.connect(analyser);
  osc.start();
  sourceNode = osc;
  running = true;
  $("source-status").textContent = `Oscillator simulator running (${osc.type}, ${$("freq").value} Hz).`;
  $("sim-controls").hidden = false;
  setRunningUI(true);
  loop();
}

function stopAll() {
  running = false;
  cancelAnimationFrame(rafId);
  disconnectSource();
  $("source-status").textContent = "Stopped.";
  $("sim-controls").hidden = true;
  setRunningUI(false);
  clearMeasurements();
}

function clearMeasurements() {
  for (const id of ["m-freq-zc", "m-freq-fft", "m-rms", "m-peak", "m-dc", "m-clip"]) {
    $(id).textContent = "—";
  }
}

function drawGrid(ctx, w, h) {
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= w; x += w / 10) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
  for (let y = 0; y <= h; y += h / 8) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
  ctx.stroke();
  ctx.strokeStyle = "#334155";
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();
}

function drawScope(timeData) {
  const w = scopeCanvas.width;
  const h = scopeCanvas.height;
  scopeCtx.fillStyle = "#0b1220";
  scopeCtx.fillRect(0, 0, w, h);
  drawGrid(scopeCtx, w, h);
  const shown = Number($("timebase").value);
  const data = timeData.slice(0, shown);
  scopeCtx.strokeStyle = "#38bdf8";
  scopeCtx.lineWidth = 1.5;
  scopeCtx.beginPath();
  for (let i = 0; i < data.length; i++) {
    const x = (i / (data.length - 1)) * w;
    const y = ((1 - data[i]) / 2) * h;
    if (i === 0) scopeCtx.moveTo(x, y);
    else scopeCtx.lineTo(x, y);
  }
  scopeCtx.stroke();
}

function drawSpectrum(freqData) {
  const w = spectrumCanvas.width;
  const h = spectrumCanvas.height;
  spectrumCtx.fillStyle = "#0b1220";
  spectrumCtx.fillRect(0, 0, w, h);
  drawGrid(spectrumCtx, w, h);
  const minF = 20;
  const maxF = 20000;
  const sampleRate = audioCtx.sampleRate;
  const binHz = sampleRate / FFT_SIZE;
  spectrumCtx.strokeStyle = "#a78bfa";
  spectrumCtx.lineWidth = 1.5;
  spectrumCtx.beginPath();
  let started = false;
  let peakDb = -Infinity;
  let peakX = 0;
  for (let i = 1; i < freqData.length; i++) {
    const f = i * binHz;
    if (f < minF || f > maxF) continue;
    const x = ((Math.log10(f) - Math.log10(minF)) / (Math.log10(maxF) - Math.log10(minF))) * w;
    // freqData is in dBFS (AnalyserNode), map -90..0 dB to bottom..top.
    const db = freqData[i];
    const y = h - ((db + 90) / 90) * h;
    if (!started) { spectrumCtx.moveTo(x, y); started = true; }
    else spectrumCtx.lineTo(x, y);
    if (db > peakDb) { peakDb = db; peakX = x; }
  }
  spectrumCtx.stroke();
  if (peakDb > -Infinity) {
    spectrumCtx.fillStyle = "#fbbf24";
    spectrumCtx.beginPath();
    spectrumCtx.arc(peakX, h - ((peakDb + 90) / 90) * h, 4, 0, Math.PI * 2);
    spectrumCtx.fill();
  }
}

function updateMeasurements(timeData, freqData) {
  const sampleRate = audioCtx.sampleRate;
  const rms = computeRms(timeData);
  const peak = computePeak(timeData);
  $("m-freq-zc").textContent = formatFrequency(zeroCrossingFrequency(timeData, sampleRate));
  $("m-freq-fft").textContent = formatFrequency(dominantFrequency(freqData.map((db) => Math.pow(10, db / 20)), sampleRate, FFT_SIZE));
  $("m-rms").textContent = `${formatDbfs(toDbfs(rms))} (${rms.toFixed(3)})`;
  $("m-peak").textContent = `${formatDbfs(toDbfs(peak))} (${peak.toFixed(3)})`;
  $("m-dc").textContent = computeDcOffset(timeData).toFixed(4);
  const clipping = detectClipping(timeData);
  $("m-clip").textContent = clipping ? "YES — reduce gain" : "No";
  $("m-clip").style.color = clipping ? "#f87171" : "";
}

function loop() {
  if (!running) return;
  const timeData = new Float32Array(analyser.fftSize);
  const freqData = new Float32Array(analyser.frequencyBinCount);
  if (!frozen) {
    analyser.getFloatTimeDomainData(timeData);
    analyser.getFloatFrequencyData(freqData);
    frozenTimeData = timeData;
    frozenFreqData = freqData;
  } else {
    timeData.set(frozenTimeData);
    freqData.set(frozenFreqData);
  }
  drawScope(timeData);
  drawSpectrum(freqData);
  updateMeasurements(timeData, freqData);
  rafId = requestAnimationFrame(loop);
}

function download(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCSV() {
  if (!frozenTimeData) return;
  download("waveform.csv", new Blob([samplesToCSV(frozenTimeData, audioCtx.sampleRate)], { type: "text/csv" }));
}

function encodeWav(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

async function exportWav() {
  if (!analyser || !audioCtx) return;
  $("btn-wav").disabled = true;
  $("btn-wav").textContent = "Recording…";
  const chunks = [];
  const target = audioCtx.sampleRate; // 1 second
  let collected = 0;
  await new Promise((resolve) => {
    const tick = () => {
      const buf = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(buf);
      chunks.push(buf);
      collected += buf.length;
      if (collected >= target) resolve();
      else requestAnimationFrame(tick);
    };
    tick();
  });
  const all = new Float32Array(collected);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.length;
  }
  download("capture.wav", encodeWav(all.slice(0, target), audioCtx.sampleRate));
  $("btn-wav").disabled = false;
  $("btn-wav").textContent = "Export WAV (1 s)";
}

$("btn-mic").addEventListener("click", startMic);
$("btn-sim").addEventListener("click", startSimulator);
$("btn-stop").addEventListener("click", stopAll);
$("btn-freeze").addEventListener("click", () => {
  frozen = !frozen;
  $("btn-freeze").textContent = frozen ? "Resume" : "Freeze";
});
$("btn-csv").addEventListener("click", exportCSV);
$("btn-wav").addEventListener("click", exportWav);
$("waveform").addEventListener("change", () => {
  if (sourceNode && sourceNode.type !== undefined) sourceNode.type = $("waveform").value;
});
$("freq").addEventListener("input", () => {
  $("freq-out").textContent = `${$("freq").value} Hz`;
  if (sourceNode && sourceNode.frequency) sourceNode.frequency.value = Number($("freq").value);
});
$("sim-gain").addEventListener("input", () => {
  $("sim-gain-out").textContent = `${$("sim-gain").value}%`;
});
