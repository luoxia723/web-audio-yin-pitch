export interface YinDetectionOptions {
  minHz?: number;
  maxHz?: number;
  rmsThreshold?: number;
  yinThreshold?: number;
  maxFallbackYin?: number;
}

export interface YinDetectionResult {
  hz: number | null;
  confidence: number;
  rms: number;
  db: number;
  voiced: boolean;
}

export interface NoteInfo {
  hz: number;
  exactHz: number;
  midi: number;
  midiFloat: number;
  note: string;
  octave: number;
  noteName: string;
  cents: number;
}

export interface VoiceTypeSpec {
  id: 'bass' | 'baritone' | 'tenor' | 'alto' | 'mezzo-soprano' | 'soprano';
  name: string;
  group: string;
  lowNote: string;
  highNote: string;
  lowMidi: number;
  highMidi: number;
  lowHz: number;
  highHz: number;
  tessitura: string;
}

export interface VocalRangeClassification {
  primary: VoiceTypeSpec;
  secondary: VoiceTypeSpec;
  isNarrowSpan: boolean;
  lowMidi: number;
  highMidi: number;
  lowNote: string;
  highNote: string;
  lowHz: number;
  highHz: number;
  semitones: number;
  octaves: number;
  ranking: Array<{ id: string; name: string; score: number; overlapSemitones: number }>;
}

export interface SpeakingPitchReport {
  sampleCount: number;
  medianHz: number;
  meanHz: number;
  lowHz: number;
  highHz: number;
  spanSemitones: number;
  closestNote: string;
  tier: { id: string; label: string; minHz: number; maxHz: number };
}

export declare const VOICE_TYPES: VoiceTypeSpec[];
export declare const SPEAKING_TIERS: Array<{ id: string; label: string; minHz: number; maxHz: number }>;

export declare function midiToFreq(midi: number, a4?: number): number;
export declare function freqToMidiFloat(hz: number, a4?: number): number;
export declare function midiToNoteName(midi: number): string;
export declare function noteNameToMidi(name: string): number;
export declare function freqToNoteInfo(hz: number, a4?: number): NoteInfo | null;
export declare function centsBetween(freqA: number, freqB: number): number;
export declare function recommendedFftSize(sampleRate: number, baseFftSize?: number): number;
export declare function detectPitchYIN(
  buffer: Float32Array | number[],
  sampleRate: number,
  options?: YinDetectionOptions
): YinDetectionResult;
export declare function createPitchTracker(options?: Record<string, number>): {
  push(detection: YinDetectionResult, timestampMs?: number): {
    voiced: boolean;
    suppressedOctave?: boolean;
    hz: number | null;
    noteInfo: NoteInfo | null;
    sustainProgress: number;
    sustained: boolean;
    sustainedMidi: number | null;
    sustainedHz?: number | null;
    confidence: number;
    rms: number;
    db: number;
  };
  reset(): void;
};
export declare function classifyVocalRange(
  lowNoteOrMidi: string | number,
  highNoteOrMidi: string | number
): VocalRangeClassification | null;
export declare function analyzeSpeakingPitch(hzSamples: number[]): SpeakingPitchReport | null;
