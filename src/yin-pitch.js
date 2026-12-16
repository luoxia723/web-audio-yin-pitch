/*!
 * web-audio-yin-pitch v1.0.0
 * Zero-dependency sub-cent YIN pitch detector, octave-jump stabilizer,
 * equal-temperament note converter, and vocal range classifier.
 *
 * Extracted from the browser-local DSP engine powering https://notegauge.com
 * Released under the MIT License.
 */
(function (rootScope, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.WebAudioYinPitch = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  var NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var NATURAL_SEMITONES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  var VOICE_TYPES = [
    {
      id: 'bass',
      name: 'Bass',
      group: 'Male / Low',
      lowNote: 'E2',
      highNote: 'E4',
      lowMidi: 40,
      highMidi: 64,
      lowHz: 82.41,
      highHz: 329.63,
      tessitura: 'G2–C4'
    },
    {
      id: 'baritone',
      name: 'Baritone',
      group: 'Male / Mid-Low',
      lowNote: 'A2',
      highNote: 'A4',
      lowMidi: 45,
      highMidi: 69,
      lowHz: 110.0,
      highHz: 440.0,
      tessitura: 'C3–F4'
    },
    {
      id: 'tenor',
      name: 'Tenor',
      group: 'Male / High',
      lowNote: 'C3',
      highNote: 'C5',
      lowMidi: 48,
      highMidi: 72,
      lowHz: 130.81,
      highHz: 523.25,
      tessitura: 'E3–A4'
    },
    {
      id: 'alto',
      name: 'Alto',
      group: 'Female / Low',
      lowNote: 'F3',
      highNote: 'F5',
      lowMidi: 53,
      highMidi: 77,
      lowHz: 174.61,
      highHz: 698.46,
      tessitura: 'A3–D5'
    },
    {
      id: 'mezzo-soprano',
      name: 'Mezzo-Soprano',
      group: 'Female / Mid',
      lowNote: 'A3',
      highNote: 'A5',
      lowMidi: 57,
      highMidi: 81,
      lowHz: 220.0,
      highHz: 880.0,
      tessitura: 'C4–F5'
    },
    {
      id: 'soprano',
      name: 'Soprano',
      group: 'Female / High',
      lowNote: 'C4',
      highNote: 'C6',
      lowMidi: 60,
      highMidi: 84,
      lowHz: 261.63,
      highHz: 1046.5,
      tessitura: 'E4–A5'
    }
  ];

  var SPEAKING_TIERS = [
    { id: 'ultra-deep', label: 'Ultra-Deep Resonance', minHz: 55, maxHz: 95 },
    { id: 'deep', label: 'Deep Voice', minHz: 95, maxHz: 120 },
    { id: 'warm-low-mid', label: 'Warm Low-Mid', minHz: 120, maxHz: 150 },
    { id: 'balanced-mid', label: 'Balanced Mid', minHz: 150, maxHz: 185 },
    { id: 'bright-mid-high', label: 'Bright Mid-High', minHz: 185, maxHz: 225 },
    { id: 'high-bright', label: 'High & Light', minHz: 225, maxHz: 420 }
  ];

  function clamp(val, min, max) {
    return val < min ? min : (val > max ? max : val);
  }

  function midiToFreq(midi, a4) {
    var ref = typeof a4 === 'number' && a4 > 0 ? a4 : 440;
    return ref * Math.pow(2, (midi - 69) / 12);
  }

  function freqToMidiFloat(hz, a4) {
    var ref = typeof a4 === 'number' && a4 > 0 ? a4 : 440;
    if (!(hz > 0)) return NaN;
    return 69 + 12 * (Math.log(hz / ref) / Math.LN2);
  }

  function midiToNoteName(midi) {
    var m = Math.round(midi);
    var idx = ((m % 12) + 12) % 12;
    var oct = Math.floor(m / 12) - 1;
    return NOTE_NAMES[idx] + oct;
  }

  function noteNameToMidi(name) {
    if (typeof name !== 'string') return NaN;
    var normalized = name.trim()
      .replace(/\u266F/g, '#')
      .replace(/\u266D/g, 'b')
      .toUpperCase();
    var match = normalized.match(/^([A-G])([#B]?)(-?\d)$/);
    if (!match) return NaN;
    var base = NATURAL_SEMITONES[match[1]];
    if (typeof base !== 'number') return NaN;
    var acc = match[2] === '#' ? 1 : (match[2] === 'B' ? -1 : 0);
    var octave = parseInt(match[3], 10);
    var midi = (octave + 1) * 12 + base + acc;
    if (!isFinite(midi) || midi < 0 || midi > 127) return NaN;
    return midi;
  }

  function freqToNoteInfo(hz, a4) {
    var ref = typeof a4 === 'number' && a4 > 0 ? a4 : 440;
    if (!(hz > 0) || !isFinite(hz)) return null;
    var midiFloat = freqToMidiFloat(hz, ref);
    var midi = Math.round(midiFloat);
    var cents = (midiFloat - midi) * 100;
    var idx = ((midi % 12) + 12) % 12;
    var octave = Math.floor(midi / 12) - 1;
    var note = NOTE_NAMES[idx];
    return {
      hz: hz,
      exactHz: midiToFreq(midi, ref),
      midi: midi,
      midiFloat: midiFloat,
      note: note,
      octave: octave,
      noteName: note + octave,
      cents: cents
    };
  }

  function centsBetween(freqA, freqB) {
    if (!(freqA > 0) || !(freqB > 0)) return NaN;
    return 1200 * (Math.log(freqA / freqB) / Math.LN2);
  }

  /**
   * Choose an AnalyserNode fftSize large enough for low-register YIN detection (>= C2)
   * across 44.1/48 kHz (2048), 88.2/96 kHz (4096), and 192 kHz (8192) audio interfaces.
   */
  function recommendedFftSize(sampleRate, baseFftSize) {
    var base = baseFftSize || 2048;
    if (!(sampleRate > 0)) return base;
    if (sampleRate > 128000) return Math.max(base, 8192);
    if (sampleRate > 64000) return Math.max(base, 4096);
    return base;
  }

  // Reusable scratch buffers eliminate per-frame typed-array allocations and GC jitter
  var yinCleanBuf = null;
  var yinCmndfBuf = null;

  /**
   * High-accuracy YIN fundamental frequency detector (de Cheveigne & Kawahara, 2002)
   * with single-pass DC offset removal, RMS noise gating, fused early-exit CMNDF threshold
   * valley search, subharmonic anti-aliasing, and parabolic interpolation.
   */
  function detectPitchYIN(buffer, sampleRate, options) {
    var opts = options || {};
    var minHz = typeof opts.minHz === 'number' ? opts.minHz : 55;
    var maxHz = typeof opts.maxHz === 'number' ? opts.maxHz : 1400;
    var rmsThreshold = typeof opts.rmsThreshold === 'number' ? opts.rmsThreshold : 0.012;
    var yinThreshold = typeof opts.yinThreshold === 'number' ? opts.yinThreshold : 0.14;
    var maxFallbackYin = typeof opts.maxFallbackYin === 'number' ? opts.maxFallbackYin : 0.24;

    var len = buffer ? buffer.length : 0;
    if (len < 512 || !(sampleRate > 0)) {
      return { hz: null, confidence: 0, rms: 0, db: -100, voiced: false };
    }

    var mean = 0;
    for (var i = 0; i < len; i++) mean += buffer[i];
    mean /= len;

    if (!yinCleanBuf || yinCleanBuf.length < len) {
      yinCleanBuf = new Float32Array(len);
    }
    var clean = yinCleanBuf;
    var sumSq = 0;
    for (var j = 0; j < len; j++) {
      var s = buffer[j] - mean;
      clean[j] = s;
      sumSq += s * s;
    }
    var rms = Math.sqrt(sumSq / len);
    var db = rms > 1e-7 ? 20 * (Math.log(rms) / Math.LN10) : -100;

    if (rms < rmsThreshold) {
      return { hz: null, confidence: 0, rms: rms, db: db, voiced: false };
    }

    var halfLen = Math.floor(len / 2);
    // Search above maxHz (>=1600 Hz) first so high notes above maxHz are cleanly rejected
    // rather than aliasing onto their 2x-period subharmonic valley.
    var searchMaxHz = Math.max(maxHz, 1600);
    var searchMinTau = Math.max(2, Math.floor(sampleRate / searchMaxHz));
    var maxTau = Math.min(halfLen - 2, Math.ceil(sampleRate / minHz));
    if (maxTau <= searchMinTau + 2) {
      return { hz: null, confidence: 0, rms: rms, db: db, voiced: false };
    }

    if (!yinCmndfBuf || yinCmndfBuf.length < maxTau + 2) {
      yinCmndfBuf = new Float32Array(maxTau + 2);
    }
    var cmndf = yinCmndfBuf;
    cmndf[0] = 1;
    var runningSum = 0;
    var tauEstimate = -1;
    var inValley = false;

    for (var tau = 1; tau <= maxTau + 1; tau++) {
      var diffSum = 0;
      for (var k = 0; k < halfLen; k++) {
        var delta = clean[k] - clean[k + tau];
        diffSum += delta * delta;
      }
      runningSum += diffSum;
      var val = runningSum > 0 ? (diffSum * tau) / runningSum : 1;
      cmndf[tau] = val;

      if (inValley) {
        if (tau <= maxTau) {
          if (val >= cmndf[tau - 1]) {
            tauEstimate = tau - 1;
            break;
          }
        } else {
          tauEstimate = maxTau;
          break;
        }
      } else if (tau >= searchMinTau && tau <= maxTau && val < yinThreshold) {
        inValley = true;
      }
    }

    if (tauEstimate === -1) {
      var bestVal = maxFallbackYin;
      var bestIdx = -1;
      for (var u = searchMinTau; u <= maxTau; u++) {
        if (cmndf[u] < bestVal && cmndf[u] <= cmndf[u - 1] && cmndf[u] <= cmndf[u + 1]) {
          bestVal = cmndf[u];
          bestIdx = u;
        }
      }
      tauEstimate = bestIdx;
    }

    if (tauEstimate === -1) {
      return { hz: null, confidence: 0, rms: rms, db: db, voiced: false };
    }

    var minCmndf = cmndf[tauEstimate];
    var betterTau = tauEstimate;
    if (tauEstimate > 1 && tauEstimate < maxTau + 1) {
      var s0 = cmndf[tauEstimate - 1];
      var s1 = cmndf[tauEstimate];
      var s2 = cmndf[tauEstimate + 1];
      var denom = 2 * (2 * s1 - s2 - s0);
      if (Math.abs(denom) > 1e-12) {
        var shift = (s2 - s0) / denom;
        if (Math.abs(shift) <= 1) {
          betterTau = tauEstimate + shift;
        }
      }
    }

    var hz = sampleRate / betterTau;
    if (!isFinite(hz) || hz < minHz || hz > maxHz) {
      return { hz: null, confidence: 0, rms: rms, db: db, voiced: false };
    }

    var confidence = clamp(1 - minCmndf, 0, 1);
    return {
      hz: hz,
      confidence: confidence,
      rms: rms,
      db: db,
      voiced: confidence >= 0.72
    };
  }

  function median(values) {
    if (!values || !values.length) return NaN;
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function percentile(sorted, p) {
    if (!sorted.length) return NaN;
    var idx = clamp(p, 0, 1) * (sorted.length - 1);
    var lo = Math.floor(idx);
    var hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }

  /**
   * Real-time pitch tracker with median smoothing, single-frame octave-jump suppression,
   * sub-bass vocal-fry guard, and frame-rate-independent sustain locking.
   */
  function createPitchTracker(options) {
    var opts = options || {};
    var windowSize = opts.windowSize || 5;
    var octaveConfirmFrames = opts.octaveConfirmFrames || 3;
    var octaveConfirmMs = typeof opts.octaveConfirmMs === 'number' ? opts.octaveConfirmMs : 70;
    var sustainMs = opts.sustainMs || 420;
    var minSustainFrames = opts.minSustainFrames || 4;
    var sustainToleranceSemitones = opts.sustainToleranceSemitones || 0.55;
    var maxGapMs = typeof opts.maxGapMs === 'number' ? opts.maxGapMs : 220;
    var unvoicedResetMs = typeof opts.unvoicedResetMs === 'number' ? opts.unvoicedResetMs : 180;
    var lockReleaseMs = typeof opts.lockReleaseMs === 'number' ? opts.lockReleaseMs : 550;
    var a4 = opts.a4 || 440;
    var lowGuardHz = typeof opts.lowGuardHz === 'number' ? opts.lowGuardHz : 0;
    var lowGuardConfidence = typeof opts.lowGuardConfidence === 'number' ? opts.lowGuardConfidence : 0.86;
    var lowGuardRms = typeof opts.lowGuardRms === 'number' ? opts.lowGuardRms : 0.022;
    var lowGuardSustainMs = typeof opts.lowGuardSustainMs === 'number' ? opts.lowGuardSustainMs : Math.max(sustainMs, 620);

    var history = [];
    var lockedMidi = null;
    var octaveCandidate = null;
    var octaveStreak = 0;
    var octaveStartTs = 0;
    var unvoicedStreak = 0;
    var unvoicedStartTs = 0;
    var sustainAnchorMidi = null;
    var sustainElapsedMs = 0;
    var lastVoicedTs = 0;
    var sustainSumMidi = 0;
    var sustainCount = 0;

    function reset() {
      history = [];
      lockedMidi = null;
      octaveCandidate = null;
      octaveStreak = 0;
      octaveStartTs = 0;
      unvoicedStreak = 0;
      unvoicedStartTs = 0;
      sustainAnchorMidi = null;
      sustainElapsedMs = 0;
      lastVoicedTs = 0;
      sustainSumMidi = 0;
      sustainCount = 0;
    }

    function push(detection, timestampMs) {
      var ts = typeof timestampMs === 'number' ? timestampMs : Date.now();
      var blockedSubBass = false;
      if (detection && detection.voiced && detection.hz > 0 && lowGuardHz > 0 && detection.hz < lowGuardHz) {
        if ((detection.confidence || 0) < lowGuardConfidence || (detection.rms || 0) < lowGuardRms) {
          blockedSubBass = true;
        }
      }
      if (!detection || !detection.voiced || !(detection.hz > 0) || blockedSubBass) {
        if (unvoicedStreak === 0) unvoicedStartTs = ts;
        unvoicedStreak++;
        octaveCandidate = null;
        octaveStreak = 0;
        octaveStartTs = 0;
        var unvoicedElapsed = ts - unvoicedStartTs;
        if (unvoicedElapsed >= unvoicedResetMs) {
          history = [];
          sustainAnchorMidi = null;
          sustainElapsedMs = 0;
          sustainCount = 0;
          lastVoicedTs = 0;
          if (unvoicedElapsed >= lockReleaseMs) lockedMidi = null;
        }
        return {
          voiced: false,
          hz: null,
          noteInfo: null,
          sustainProgress: 0,
          sustained: false,
          sustainedMidi: null,
          confidence: detection ? detection.confidence : 0,
          rms: detection ? detection.rms : 0,
          db: detection ? detection.db : -100
        };
      }

      unvoicedStreak = 0;
      unvoicedStartTs = 0;
      var gapMs = lastVoicedTs > 0 ? (ts - lastVoicedTs) : 0;
      if (lastVoicedTs > 0 && (gapMs < 0 || gapMs > maxGapMs)) {
        history = [];
        octaveCandidate = null;
        octaveStreak = 0;
        octaveStartTs = 0;
        sustainAnchorMidi = null;
        sustainElapsedMs = 0;
        sustainSumMidi = 0;
        sustainCount = 0;
        if (gapMs > lockReleaseMs) lockedMidi = null;
        gapMs = 0;
      }

      var rawMidi = freqToMidiFloat(detection.hz, a4);

      if (lockedMidi !== null) {
        var diff = Math.abs(rawMidi - lockedMidi);
        var isOctaveLeap = (diff >= 10.5 && diff <= 13.5) || (diff >= 22.5 && diff <= 25.5);
        if (isOctaveLeap) {
          if (octaveCandidate !== null && Math.abs(rawMidi - octaveCandidate) < 1.2) {
            octaveStreak++;
          } else {
            octaveCandidate = rawMidi;
            octaveStreak = 1;
            octaveStartTs = ts;
          }
          var octaveReady = octaveStreak >= octaveConfirmFrames && (ts - octaveStartTs) >= octaveConfirmMs;
          if (!octaveReady) {
            lastVoicedTs = ts;
            var heldHz = midiToFreq(lockedMidi, a4);
            var heldInfo = freqToNoteInfo(heldHz, a4);
            var heldReqMs = (lowGuardHz > 0 && heldHz < lowGuardHz) ? lowGuardSustainMs : sustainMs;
            return {
              voiced: true,
              suppressedOctave: true,
              hz: heldHz,
              noteInfo: heldInfo,
              sustainProgress: sustainAnchorMidi !== null ? clamp(sustainElapsedMs / heldReqMs, 0, 1) : 0,
              sustained: false,
              sustainedMidi: null,
              confidence: detection.confidence,
              rms: detection.rms,
              db: detection.db
            };
          } else {
            history = [rawMidi];
            lockedMidi = rawMidi;
            octaveCandidate = null;
            octaveStreak = 0;
            octaveStartTs = 0;
          }
        } else {
          octaveCandidate = null;
          octaveStreak = 0;
          octaveStartTs = 0;
        }
      }

      history.push(rawMidi);
      if (history.length > windowSize) history.shift();

      var smoothMidi = median(history);
      lockedMidi = smoothMidi;

      if (sustainAnchorMidi === null || Math.abs(smoothMidi - sustainAnchorMidi) > sustainToleranceSemitones) {
        sustainAnchorMidi = smoothMidi;
        sustainElapsedMs = 0;
        sustainSumMidi = smoothMidi;
        sustainCount = 1;
      } else {
        sustainElapsedMs += gapMs;
        sustainSumMidi += smoothMidi;
        sustainCount++;
        sustainAnchorMidi = sustainSumMidi / sustainCount;
      }
      lastVoicedTs = ts;

      var smoothHz = midiToFreq(smoothMidi, a4);
      var reqSustainMs = (lowGuardHz > 0 && smoothHz < lowGuardHz) ? lowGuardSustainMs : sustainMs;
      var sustainProgress = clamp(sustainElapsedMs / reqSustainMs, 0, 1);
      var sustained = sustainElapsedMs >= reqSustainMs && sustainCount >= minSustainFrames;
      var noteInfo = freqToNoteInfo(smoothHz, a4);

      return {
        voiced: true,
        suppressedOctave: false,
        hz: smoothHz,
        noteInfo: noteInfo,
        sustainProgress: sustainProgress,
        sustained: sustained,
        sustainedMidi: sustained ? Math.round(sustainAnchorMidi) : null,
        sustainedHz: sustained ? midiToFreq(sustainAnchorMidi, a4) : null,
        confidence: detection.confidence,
        rms: detection.rms,
        db: detection.db
      };
    }

    return {
      push: push,
      reset: reset
    };
  }

  /**
   * Classifies a singing pitch span (MIDI numbers or note strings like 'A2', 'G4')
   * against the 6 standard choral/studio voice categories.
   */
  function classifyVocalRange(lowNoteOrMidi, highNoteOrMidi) {
    var m1 = typeof lowNoteOrMidi === 'number' ? lowNoteOrMidi : noteNameToMidi(lowNoteOrMidi);
    var m2 = typeof highNoteOrMidi === 'number' ? highNoteOrMidi : noteNameToMidi(highNoteOrMidi);
    if (isNaN(m1) || isNaN(m2)) return null;
    var lo = Math.min(Math.round(m1), Math.round(m2));
    var hi = Math.max(Math.round(m1), Math.round(m2));
    var semitones = hi - lo;
    var octaves = +(semitones / 12).toFixed(2);
    var userCenter = (lo + hi) / 2;

    var scored = VOICE_TYPES.map(function (vt) {
      var vtCenter = (vt.lowMidi + vt.highMidi) / 2;
      var overlapLo = Math.max(lo, vt.lowMidi);
      var overlapHi = Math.min(hi, vt.highMidi);
      var overlap = Math.max(0, overlapHi - overlapLo);
      var unionSpan = Math.max(1, Math.max(hi, vt.highMidi) - Math.min(lo, vt.lowMidi));
      var iou = overlap / unionSpan;
      var centerDist = Math.abs(userCenter - vtCenter);
      var lowDist = Math.abs(lo - vt.lowMidi);
      var highDist = Math.abs(hi - vt.highMidi);
      var score = iou * 55 + Math.max(0, 35 - centerDist * 3.2) + Math.max(0, 15 - (lowDist + highDist) * 0.65);
      return {
        type: vt,
        score: score,
        centerDist: centerDist,
        overlapSemitones: overlap
      };
    });

    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.centerDist - b.centerDist;
    });

    return {
      primary: scored[0].type,
      secondary: scored[1].type,
      isNarrowSpan: semitones < 10,
      lowMidi: lo,
      highMidi: hi,
      lowNote: midiToNoteName(lo),
      highNote: midiToNoteName(hi),
      lowHz: +midiToFreq(lo, 440).toFixed(1),
      highHz: +midiToFreq(hi, 440).toFixed(1),
      semitones: semitones,
      octaves: octaves,
      ranking: scored.map(function (s) {
        return { id: s.type.id, name: s.type.name, score: +s.score.toFixed(1), overlapSemitones: s.overlapSemitones };
      })
    };
  }

  /**
   * Computes 5%-trimmed median speaking fundamental frequency (F0), P10-P90 pitch variability,
   * and 6-tier speaking resonance band from an array of voiced Hz frames.
   */
  function analyzeSpeakingPitch(hzSamples) {
    if (!hzSamples || !hzSamples.length) return null;
    var valid = [];
    for (var i = 0; i < hzSamples.length; i++) {
      var h = hzSamples[i];
      if (typeof h === 'number' && isFinite(h) && h >= 55 && h <= 450) {
        valid.push(h);
      }
    }
    if (valid.length < 5) return null;

    var sorted = valid.slice().sort(function (a, b) { return a - b; });
    var trimCount = Math.floor(sorted.length * 0.05);
    var trimmed = sorted.slice(trimCount, sorted.length - trimCount);
    if (trimmed.length < 3) trimmed = sorted;

    var medHz = percentile(trimmed, 0.5);
    var p10Hz = percentile(trimmed, 0.1);
    var p90Hz = percentile(trimmed, 0.9);
    var sum = 0;
    for (var j = 0; j < trimmed.length; j++) sum += trimmed[j];
    var meanHz = sum / trimmed.length;
    var spanSemitones = 12 * (Math.log(p90Hz / p10Hz) / Math.LN2);

    var tier = SPEAKING_TIERS[SPEAKING_TIERS.length - 1];
    for (var k = 0; k < SPEAKING_TIERS.length; k++) {
      if (medHz >= SPEAKING_TIERS[k].minHz && medHz < SPEAKING_TIERS[k].maxHz) {
        tier = SPEAKING_TIERS[k];
        break;
      }
    }
    if (medHz < SPEAKING_TIERS[0].minHz) tier = SPEAKING_TIERS[0];

    var noteInfo = freqToNoteInfo(medHz, 440);
    return {
      sampleCount: valid.length,
      medianHz: +medHz.toFixed(1),
      meanHz: +meanHz.toFixed(1),
      lowHz: +p10Hz.toFixed(1),
      highHz: +p90Hz.toFixed(1),
      spanSemitones: +spanSemitones.toFixed(1),
      closestNote: noteInfo ? noteInfo.noteName : '--',
      tier: tier
    };
  }

  return {
    VOICE_TYPES: VOICE_TYPES,
    SPEAKING_TIERS: SPEAKING_TIERS,
    midiToFreq: midiToFreq,
    freqToMidiFloat: freqToMidiFloat,
    midiToNoteName: midiToNoteName,
    noteNameToMidi: noteNameToMidi,
    freqToNoteInfo: freqToNoteInfo,
    centsBetween: centsBetween,
    recommendedFftSize: recommendedFftSize,
    detectPitchYIN: detectPitchYIN,
    createPitchTracker: createPitchTracker,
    classifyVocalRange: classifyVocalRange,
    analyzeSpeakingPitch: analyzeSpeakingPitch
  };
});
