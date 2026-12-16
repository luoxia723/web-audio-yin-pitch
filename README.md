# web-audio-yin-pitch

Zero-dependency, sub-cent **YIN fundamental frequency (`F0`) pitch detector**, **octave-jump stabilizer**, **equal-temperament note/cents converter**, and **6-category vocal range classifier** for the browser **Web Audio API** and **Node.js**.

Extracted from the browser-local acoustic DSP engine powering **[NoteGauge](https://notegauge.com/)**.

---

## Why YIN for Human Voice & Musical Instruments?

Naive zero-crossing counters and raw FFT peak pickers routinely misread singing and speech by an entire octave (`±12 semitones`) because human vocal folds—especially in chest register—often radiate a **second harmonic (`2× F0`) stronger than the fundamental (`F0`)**.

`web-audio-yin-pitch` implements the time-domain **YIN estimator** (*de Cheveigné & Kawahara, JASA 2002*) tuned specifically for real-time 60 fps browser audio frames:

- **Sub-cent accuracy (`< 0.3 cents` synthetic error)** across `C2–C6` (`65.4 Hz – 1046.5 Hz`) even when the 2nd harmonic is louder than the fundamental.
- **Fused early-exit CMNDF loop + reusable typed-array buffers**: cuts per-frame CPU work by 3×–7× and allocates **zero** `Float32Array` garbage during active microphone capture.
- **Subharmonic anti-aliasing**: searches above `maxHz` (`≥ 1600 Hz`) before applying register caps so an `A5 (880 Hz)` sung during a chest-voice test is cleanly rejected rather than aliasing onto `A4 (440 Hz)`.
- **High-sample-rate aware (`44.1 / 48 / 96 / 192 kHz`)**: `recommendedFftSize(sampleRate)` automatically scales the analysis window so low `C2–E2` bass fundamentals always fit at least two full periods inside the buffer.
- **Cadence-independent `PitchTracker`**: 5-frame median smoothing, dual frame+millisecond octave-leap confirmation, sub-bass vocal-fry guard, and sustain-duration locking across 30 Hz, 60 Hz, and 120 Hz displays.

---

## Live Production Demos

Try the engine live in your browser (100% client-side Web Audio API, zero audio upload, no login):

- **[Free Online Vocal Range Test](https://notegauge.com/)** — Guided & free-sing lowest-to-highest note capture with instant 6-voice-type classification.
- **[Online Pitch Detector & Chromatic Strobe Tuner](https://notegauge.com/pitch-detector)** — Real-time Hz readout, `±50` cents deviation gauge, and `A4 = 432 / 440 / 442 / 444 Hz` calibration.
- **[Voice Hz Test (Speaking Pitch Analyzer)](https://notegauge.com/voice-hz-test)** — 10-second conversational fundamental frequency (`F0`) median & resonance band analyzer.
- **[Interactive Vocal Range Chart (Notes & Hz)](https://notegauge.com/vocal-range-chart)** — Playable `C2–C6` reference atlas covering Bass, [Baritone](https://notegauge.com/voice-types/baritone), Tenor, Alto, Mezzo-Soprano, and Soprano, plus [Male Vocal Ranges](https://notegauge.com/male-vocal-range) and [Note Frequency Chart (`C0–C8`)](https://notegauge.com/note-frequency-chart).
- **[DSP Accuracy & Testing Methodology](https://notegauge.com/accuracy-and-methodology)** — Full signal-processing specification and synthetic benchmark results.

---

## Quick Start

### 1. Browser (Web Audio API `AnalyserNode`)

Disable browser WebRTC voice filters (`echoCancellation`, `noiseSuppression`, `autoGainControl`) when requesting the microphone so sustained singing notes are not attenuated as background noise:

```html
<script src="src/yin-pitch.js"></script>
<script>
  const dsp = window.WebAudioYinPitch;
  const tracker = dsp.createPitchTracker({ windowSize: 5, sustainMs: 420 });

  async function startPitchMonitor() {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = dsp.recommendedFftSize(ctx.sampleRate, 2048);
    ctx.createMediaStreamSource(stream).connect(analyser);

    const timeBuf = new Float32Array(analyser.fftSize);
    function tick() {
      analyser.getFloatTimeDomainData(timeBuf);
      const raw = dsp.detectPitchYIN(timeBuf, ctx.sampleRate, { minHz: 60, maxHz: 1300 });
      const state = tracker.push(raw, performance.now());
      if (state.voiced && state.noteInfo) {
        console.log(state.noteInfo.noteName, state.hz.toFixed(2) + ' Hz', state.noteInfo.cents.toFixed(1) + 'c');
      }
      requestAnimationFrame(tick);
    }
    tick();
  }
</script>
```

See [`examples/browser-mic-demo.html`](./examples/browser-mic-demo.html) for a complete runnable single-file example.

### 2. Node.js / CommonJS

```js
const dsp = require('./src/yin-pitch.js');

// 1. Equal-temperament note & frequency conversion
console.log(dsp.midiToFreq(69, 440));          // 440
console.log(dsp.freqToNoteInfo(349.23, 440));  // { noteName: 'F4', midi: 65, cents: 0.01, ... }

// 2. Classify a captured singing vocal range
const range = dsp.classifyVocalRange('A2', 'G4');
console.log(range.primary.name, range.semitones, range.octaves);
// -> 'Baritone', 22, 1.83

// 3. Analyze speaking fundamental frequency samples (5% outlier-trimmed median)
const speech = dsp.analyzeSpeakingPitch([114, 118, 110, 115, 112, 116, 113]);
console.log(speech.medianHz, speech.closestNote, speech.tier.label);
// -> 114, 'A#2', 'Deep Voice'
```

---

## Synthetic Benchmark Accuracy

Verified in [`test/yin-pitch.test.js`](./test/yin-pitch.test.js) on multi-harmonic synthetic vocal waveforms (`0.55× f0 + 0.70× 2f0 + 0.30× 3f0 + 0.12× 4f0`, where the 2nd harmonic exceeds the fundamental):

| Target Note | Exact Frequency (`A4 = 440 Hz`) | `44.1 kHz` (`N=2048`) | `48 kHz` (`N=2048`) | `96 kHz` (`N=4096`) |
| --- | ---: | ---: | ---: | ---: |
| **C2** | `65.41 Hz` | `< 0.3c` | `< 0.3c` | `< 0.3c` |
| **E2** (Bass low) | `82.41 Hz` | `< 0.2c` | `< 0.2c` | `< 0.2c` |
| **A2** (Baritone low) | `110.00 Hz` | `< 0.2c` | `< 0.2c` | `< 0.2c` |
| **C4** (Middle C) | `261.63 Hz` | `< 0.1c` | `< 0.1c` | `< 0.1c` |
| **A4** (Concert A) | `440.00 Hz` | `< 0.1c` | `< 0.1c` | `< 0.1c` |
| **C6** (Soprano High C) | `1046.50 Hz` | `< 0.2c` | `< 0.2c` | `< 0.1c` |

Run the test suite locally with Node 18+:

```bash
npm test
```

---

## API Reference

- **`detectPitchYIN(buffer, sampleRate, options?)`** — Returns `{ hz, confidence, rms, db, voiced }`. Options: `minHz` (`55`), `maxHz` (`1400`), `rmsThreshold` (`0.012`), `yinThreshold` (`0.14`).
- **`recommendedFftSize(sampleRate, baseFftSize?)`** — Returns `2048` at `≤ 64 kHz`, `4096` at `88.2–96 kHz`, and `8192` at `192 kHz`.
- **`createPitchTracker(options?)`** — Stateful frame smoother returning `{ push(detection, timestampMs), reset() }`.
- **`classifyVocalRange(lowNoteOrMidi, highNoteOrMidi)`** — Scores overlap, center proximity, and boundary distance across all 6 standard singing voice types (`Bass`, `Baritone`, `Tenor`, `Alto`, `Mezzo-Soprano`, `Soprano`).
- **`analyzeSpeakingPitch(hzSamples)`** — Trims 5% tails and returns `{ medianHz, meanHz, lowHz, highHz, spanSemitones, closestNote, tier }`.
- **`midiToFreq(midi, a4?)` / `freqToNoteInfo(hz, a4?)` / `noteNameToMidi(name)` / `midiToNoteName(midi)` / `centsBetween(freqA, freqB)`** — Pure equal-temperament pitch conversion helpers.

---

## References

1. A. de Cheveigné & H. Kawahara (2002), *"YIN, a fundamental frequency estimator for speech and music,"* Journal of the Acoustical Society of America (JASA), 111(4), 1917–1930.
2. Engineering deep dive (architecture, octave-jump suppression & Web Audio constraints): [How I Built a Sub-Cent Vocal Pitch & Range Studio in Pure Web Audio API (DEV Community)](https://dev.to/haihai_xiao_def9045a79894/how-i-built-a-sub-cent-vocal-pitch-range-studio-in-pure-web-audio-api-zero-backend-zero-483c).
3. Production browser implementation & acoustic benchmarks: [NoteGauge Accuracy & Methodology](https://notegauge.com/accuracy-and-methodology).

## License

[MIT](./LICENSE)
