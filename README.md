# Web Audio Scope

Oscilloscope &amp; spectrum analyzer that runs entirely in the browser — no install, no server.

**Live demo:** https://shunichi19990314-oss.github.io/web-audio-scope/

## What it does

- Shows a live waveform (oscilloscope) and a log-scale spectrum (20 Hz – 20 kHz) from either the microphone or a built-in oscillator
- **Oscillator simulator:** sine / square / sawtooth / triangle with adjustable frequency and gain — try the whole UI with no microphone and no permissions
- Live measurements: frequency (zero-crossing estimate + FFT dominant frequency), RMS and peak level in dBFS, DC offset, and a clipping indicator
- Freeze the display, switch the timebase, and export the current capture as **WAV (1 s)** or **CSV**

## Why this exists

Checking an audio signal usually means opening a DAW, a synth app, or installing a native oscilloscope. There is almost no open-source, zero-install browser scope that combines a waveform view, a spectrum view, live measurements, and export in one page. This fills that gap: open a page, pick a source, look at the signal. It is handy for verifying a tone generator, finding mains hum, or checking levels before a recording.

## Usage

1. Open the [live demo](https://shunichi19990314-oss.github.io/web-audio-scope/) in Chrome, Edge, Firefox, or Safari (microphone needs a secure context: https or localhost).
2. Click **Start oscillator simulator** to try it without a microphone, or **Use microphone** to analyze a real input.
3. Watch the waveform and spectrum, read the measurements, and use **Freeze**, **Export WAV (1 s)**, or **Export CSV** to capture what you see.

Microphone audio never leaves your device — everything is processed locally in the page.

## Development

No build step, no dependencies. The pure logic lives in `audio.js` (ES module) and is covered by `node:test`:

```sh
node --test tests/
```

## Browser support

| Browser | Microphone | Oscillator simulator |
| ------- | ---------- | -------------------- |
| Chrome / Edge | ✅ | ✅ |
| Firefox | ✅ | ✅ |
| Safari | ✅ | ✅ |

## License

MIT — see [LICENSE](LICENSE).
