import type { SoundCue } from '../render/animator';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      audioCtx = new Ctx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

/**
 * 2nd-order Audio EQ Cookbook biquad filter for realistic acoustic wood-body resonance.
 */
function applyBiquadFilter(
  input: Float32Array,
  sampleRate: number,
  type: 'bandpass' | 'lowpass',
  freq: number,
  q: number,
): Float32Array {
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW0;
  const a2 = 1 - alpha;

  if (type === 'bandpass') {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  } else {
    b0 = (1 - cosW0) / 2;
    b1 = 1 - cosW0;
    b2 = (1 - cosW0) / 2;
  }

  const nb0 = b0 / a0;
  const nb1 = b1 / a0;
  const nb2 = b2 / a0;
  const na1 = a1 / a0;
  const na2 = a2 / a0;

  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;

  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/**
 * Generates a realistic, dry wood-on-wood chess piece impact ("tock")
 * by driving parallel biquad wood-cavity filters with a short broadband impulse.
 */
function createWoodImpact(
  sampleRate: number,
  options: {
    durationSec: number;
    brightFreq: number;
    woodFreq: number;
    thumpFreq: number;
    gain: number;
    seed: number;
  },
): Float32Array {
  const len = Math.floor(options.durationSec * sampleRate);
  const exciter = new Float32Array(len);

  let s = options.seed;
  const nextRand = () => {
    s = (s * 16807) % 2147483647;
    return (s / 2147483647) * 2 - 1;
  };

  // Sharp sub-2.5ms physical contact impulse + micro-friction burst
  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const contactPulse = t < 0.0007 ? 1.0 : t < 0.0018 ? -0.55 : 0;
    const frictionNoise = nextRand() * Math.exp(-t * 950);
    exciter[i] = contactPulse * 0.9 + frictionNoise * 0.65;
  }

  // Filter through 3 real acoustic wood resonances (no sustained sine ringing)
  const thump = applyBiquadFilter(exciter, sampleRate, 'lowpass', options.thumpFreq, 1.35);
  const woodBody = applyBiquadFilter(exciter, sampleRate, 'bandpass', options.woodFreq, 2.3);
  const brightCrack = applyBiquadFilter(exciter, sampleRate, 'bandpass', options.brightFreq, 1.8);

  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const envThump = Math.exp(-t * 145);
    const envWood = Math.exp(-t * 210);
    const envCrack = Math.exp(-t * 420);

    const mixed =
      thump[i] * 1.65 * envThump +
      woodBody[i] * 1.45 * envWood +
      brightCrack[i] * 0.95 * envCrack;

    out[i] = Math.tanh(mixed * options.gain);
  }

  return out;
}

function addAtOffset(target: Float32Array, src: Float32Array, offsetSec: number, sampleRate: number, scale = 1) {
  const start = Math.floor(offsetSec * sampleRate);
  for (let i = 0; i < src.length && start + i < target.length; i++) {
    if (start + i >= 0) {
      target[start + i] += src[i] * scale;
    }
  }
}

/**
 * Generates deterministic mono PCM samples (-1..1) modeled closely on real wooden chess board impacts.
 */
function synthesizeCueSamples(kind: SoundCue['kind'], sampleRate: number): Float32Array {
  const durationSec =
    kind === 'checkmate' ? 0.45 : kind === 'check' ? 0.22 : kind === 'castle' ? 0.19 : 0.085;
  const len = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(len);

  if (kind === 'move') {
    const tap = createWoodImpact(sampleRate, {
      durationSec: 0.065,
      brightFreq: 1950,
      woodFreq: 760,
      thumpFreq: 260,
      gain: 1.05,
      seed: 1091,
    });
    addAtOffset(out, tap, 0, sampleRate, 1.0);
  } else if (kind === 'capture') {
    // Piece-on-piece strike followed 13ms later by heavier board placement thump
    const clack = createWoodImpact(sampleRate, {
      durationSec: 0.04,
      brightFreq: 2650,
      woodFreq: 1180,
      thumpFreq: 420,
      gain: 0.85,
      seed: 2029,
    });
    const thump = createWoodImpact(sampleRate, {
      durationSec: 0.075,
      brightFreq: 1750,
      woodFreq: 680,
      thumpFreq: 220,
      gain: 1.25,
      seed: 3041,
    });
    addAtOffset(out, clack, 0, sampleRate, 0.9);
    addAtOffset(out, thump, 0.013, sampleRate, 1.05);
  } else if (kind === 'castle') {
    const tap1 = createWoodImpact(sampleRate, {
      durationSec: 0.065,
      brightFreq: 1900,
      woodFreq: 740,
      thumpFreq: 250,
      gain: 0.98,
      seed: 4007,
    });
    const tap2 = createWoodImpact(sampleRate, {
      durationSec: 0.065,
      brightFreq: 2050,
      woodFreq: 790,
      thumpFreq: 270,
      gain: 1.05,
      seed: 5011,
    });
    addAtOffset(out, tap1, 0, sampleRate, 0.95);
    addAtOffset(out, tap2, 0.082, sampleRate, 1.0);
  } else if (kind === 'check') {
    const tap = createWoodImpact(sampleRate, {
      durationSec: 0.065,
      brightFreq: 2100,
      woodFreq: 810,
      thumpFreq: 265,
      gain: 1.05,
      seed: 6043,
    });
    addAtOffset(out, tap, 0, sampleRate, 1.0);

    // Subtle crisp low-tension double wooden/tone alert behind the tap
    const alertBuf = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.004) * Math.exp(-t * 22);
      alertBuf[i] =
        (Math.sin(2 * Math.PI * 440 * t) * 0.22 + Math.sin(2 * Math.PI * 587.33 * t) * 0.14) *
        env;
    }
    const warmAlert = applyBiquadFilter(alertBuf, sampleRate, 'lowpass', 1100, 0.9);
    addAtOffset(out, warmAlert, 0.008, sampleRate, 0.85);
  } else if (kind === 'checkmate') {
    const tap = createWoodImpact(sampleRate, {
      durationSec: 0.075,
      brightFreq: 1850,
      woodFreq: 700,
      thumpFreq: 225,
      gain: 1.2,
      seed: 7079,
    });
    addAtOffset(out, tap, 0, sampleRate, 1.05);

    const chordBuf = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.008) * Math.exp(-t * 7.5);
      chordBuf[i] =
        (Math.sin(2 * Math.PI * 261.63 * t) * 0.24 +
          Math.sin(2 * Math.PI * 329.63 * t) * 0.2 +
          Math.sin(2 * Math.PI * 392.0 * t) * 0.16) *
        env;
    }
    const warmChord = applyBiquadFilter(chordBuf, sampleRate, 'lowpass', 1200, 0.8);
    addAtOffset(out, warmChord, 0.012, sampleRate, 0.9);
  }

  for (let i = 0; i < len; i++) {
    out[i] = Math.tanh(out[i]);
  }

  return out;
}

const liveBufferCache = new Map<SoundCue['kind'], AudioBuffer>();

/**
 * Plays a synthesized wooden chess sound effect during live browser preview.
 */
export function playSoundCue(kind: SoundCue['kind']): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  let buffer = liveBufferCache.get(kind);
  if (!buffer) {
    const samples = synthesizeCueSamples(kind, ctx.sampleRate);
    buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buffer.getChannelData(0).set(samples);
    liveBufferCache.set(kind, buffer);
  }

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = 0.85;
  src.connect(gain);
  gain.connect(ctx.destination);
  src.start();
}

export interface VoiceTrackClip {
  timeMs: number;
  wavBytes: Uint8Array;
}

/**
 * Parses a standard 16-bit mono PCM WAV buffer and linearly resamples to targetRate.
 */
function decodeAndResampleWav(wavBytes: Uint8Array, targetRate: number): Float32Array {
  if (wavBytes.byteLength < 44) return new Float32Array(0);
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const srcRate = view.getUint32(24, true) || 24000;
  const channels = view.getUint16(22, true) || 1;
  const bitsPerSample = view.getUint16(34, true) || 16;
  if (bitsPerSample !== 16) return new Float32Array(0);

  let dataOffset = 12;
  let dataLength = wavBytes.byteLength - 44;
  while (dataOffset + 8 <= wavBytes.byteLength) {
    const id = String.fromCharCode(
      wavBytes[dataOffset],
      wavBytes[dataOffset + 1],
      wavBytes[dataOffset + 2],
      wavBytes[dataOffset + 3],
    );
    const size = view.getUint32(dataOffset + 4, true);
    if (id === 'data') {
      dataOffset += 8;
      dataLength = Math.min(size, wavBytes.byteLength - dataOffset);
      break;
    }
    dataOffset += 8 + size;
  }

  const srcSamplesCount = Math.floor(dataLength / (2 * channels));
  if (srcSamplesCount <= 0) return new Float32Array(0);

  const srcFloat = new Float32Array(srcSamplesCount);
  for (let i = 0; i < srcSamplesCount; i++) {
    srcFloat[i] = view.getInt16(dataOffset + i * 2 * channels, true) / 32768;
  }

  if (srcRate === targetRate) return srcFloat;

  const dstLength = Math.max(1, Math.floor((srcSamplesCount * targetRate) / srcRate));
  const dst = new Float32Array(dstLength);
  const ratio = srcRate / targetRate;
  for (let i = 0; i < dstLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = srcFloat[idx] ?? 0;
    const s1 = srcFloat[Math.min(srcSamplesCount - 1, idx + 1)] ?? s0;
    dst[i] = s0 + (s1 - s0) * frac;
  }
  return dst;
}

/**
 * Renders the complete timeline's sound cues (and optional voice clips) into a 16-bit mono PCM WAV file.
 */
export function renderAudioTrackWav(
  cues: SoundCue[],
  totalDurationMs: number,
  sampleRate = 44100,
  voiceClips: VoiceTrackClip[] = [],
): Uint8Array {
  const totalSamples = Math.max(1, Math.ceil((totalDurationMs / 1000) * sampleRate));
  const mix = new Float32Array(totalSamples);
  const cueCache = new Map<SoundCue['kind'], Float32Array>();

  for (const cue of cues) {
    let samples = cueCache.get(cue.kind);
    if (!samples) {
      samples = synthesizeCueSamples(cue.kind, sampleRate);
      cueCache.set(cue.kind, samples);
    }
    const offset = Math.floor((cue.timeMs / 1000) * sampleRate);
    for (let i = 0; i < samples.length && offset + i < totalSamples; i++) {
      if (offset + i >= 0) {
        mix[offset + i] = Math.max(-0.98, Math.min(0.98, mix[offset + i] + samples[i] * 0.85));
      }
    }
  }

  for (const clip of voiceClips) {
    const resampled = decodeAndResampleWav(clip.wavBytes, sampleRate);
    const offset = Math.floor((clip.timeMs / 1000) * sampleRate);
    for (let i = 0; i < resampled.length && offset + i < totalSamples; i++) {
      if (offset + i >= 0) {
        mix[offset + i] = Math.tanh(mix[offset + i] + resampled[i] * 0.92);
      }
    }
  }

  const dataSize = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(pos + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < totalSamples; i++) {
    const s = Math.max(-1, Math.min(1, mix[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}
