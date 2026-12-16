'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const dsp = require('../src/yin-pitch.js');

function synthHarmonicWave(freq, sampleRate, length) {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    // Realistic human vocal harmonic profile (strong 2nd & 3rd harmonics that trip naive zero-crossing/FFT peaks)
    buf[i] =
      0.55 * Math.sin(2 * Math.PI * freq * t) +
      0.70 * Math.sin(2 * Math.PI * freq * 2 * t + 0.3) +
      0.30 * Math.sin(2 * Math.PI * freq * 3 * t + 0.7) +
      0.12 * Math.sin(2 * Math.PI * freq * 4 * t);
  }
  return buf;
}

test('YIN accuracy stays strictly under 1 cent across C2–C6 with dominant 2nd harmonic (44.1 / 48 / 96 kHz)', () => {
  const notes = ['C2', 'E2', 'A2', 'C3', 'F3', 'A3', 'C4', 'F4', 'A4', 'C5', 'F5', 'C6'];
  for (const sr of [44100, 48000, 96000]) {
    const frameLen = dsp.recommendedFftSize(sr, 2048);
    for (const n of notes) {
      const targetHz = dsp.midiToFreq(dsp.noteNameToMidi(n), 440);
      const wave = synthHarmonicWave(targetHz, sr, frameLen);
      const res = dsp.detectPitchYIN(wave, sr, { minHz: 55, maxHz: 1300 });
      assert.equal(res.voiced, true, `Expected ${n} at ${sr} Hz to be voiced`);
      const errCents = Math.abs(dsp.centsBetween(res.hz, targetHz));
      assert.ok(errCents < 1.0, `Expected ${n} (${targetHz.toFixed(2)} Hz @ ${sr} Hz) < 1c error, got ${errCents.toFixed(3)}c`);
    }
  }
});

test('RMS gate rejects silence and chest-cap maxHz rejects high-note subharmonic aliasing', () => {
  const silent = new Float32Array(2048);
  assert.equal(dsp.detectPitchYIN(silent, 48000).voiced, false);

  // 880 Hz (A5) when maxHz=740 (chest-only cap) must NOT alias down to 440 Hz (A4)
  const a5 = synthHarmonicWave(880, 48000, 2048);
  const capped = dsp.detectPitchYIN(a5, 48000, { minHz: 60, maxHz: 740 });
  assert.equal(capped.hz, null, 'Pitches above maxHz must be rejected rather than subharmonic-aliased');
});

test('createPitchTracker suppresses single-frame octave glitches and locks sustained notes', () => {
  const tracker = dsp.createPitchTracker({ windowSize: 5, sustainMs: 300, minSustainFrames: 4 });
  let ts = 1000;
  let state = null;

  for (let i = 0; i < 4; i++) {
    state = tracker.push({ voiced: true, hz: 220, confidence: 0.96, rms: 0.1, db: -20 }, ts);
    ts += 80;
  }
  assert.equal(state.noteInfo.noteName, 'A3');

  // Inject single-frame 1-octave harmonic spike (440 Hz = A4)
  const glitch = tracker.push({ voiced: true, hz: 440, confidence: 0.92, rms: 0.1, db: -20 }, ts);
  assert.equal(glitch.suppressedOctave, true);
  assert.equal(glitch.noteInfo.noteName, 'A3');

  ts += 120;
  const locked = tracker.push({ voiced: true, hz: 220, confidence: 0.96, rms: 0.1, db: -20 }, ts);
  assert.equal(locked.sustained, true);
  assert.equal(locked.sustainedMidi, 57);
});

test('classifyVocalRange identifies all 6 standard singing voice types and exact semitone spans', () => {
  const cases = [
    ['E2', 'E4', 'bass', 24],
    ['A2', 'A4', 'baritone', 24],
    ['C3', 'C5', 'tenor', 24],
    ['F3', 'F5', 'alto', 24],
    ['A3', 'A5', 'mezzo-soprano', 24],
    ['C4', 'C6', 'soprano', 24],
    ['E2', 'F4', 'bass', 25]
  ];
  for (const [lo, hi, expectedId, expectedSt] of cases) {
    const cls = dsp.classifyVocalRange(lo, hi);
    assert.equal(cls.primary.id, expectedId, `Expected ${lo}-${hi} primary=${expectedId}`);
    assert.equal(cls.semitones, expectedSt);
  }
});

test('analyzeSpeakingPitch trims 5% vocal-fry/spike outliers and maps 6 resonance tiers', () => {
  const samples = [62, ...Array(36).fill(112), 340];
  const rep = dsp.analyzeSpeakingPitch(samples);
  assert.equal(rep.medianHz, 112);
  assert.equal(rep.tier.id, 'deep');
  assert.equal(rep.closestNote, 'A2');
});
