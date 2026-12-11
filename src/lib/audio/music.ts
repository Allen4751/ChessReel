import type { MusicTrackId } from '../chess/types';

/**
 * Deterministic procedural studio soundtrack generator + custom uploaded audio store.
 * Produces identical stereo/mono PCM buffers for both live browser preview and 30fps MP4 muxing.
 */

let customMusicSamples: Float32Array | null = null;
let customMusicSampleRate = 44100;

export function setCustomMusicData(samples: Float32Array | null, sampleRate = 44100): void {
  customMusicSamples = samples;
  customMusicSampleRate = sampleRate;
}

export function hasCustomMusicData(): boolean {
  return customMusicSamples !== null && customMusicSamples.length > 0;
}

/**
 * Decodes any browser-supported audio file (MP3/WAV/OGG/M4A) into mono 44.1kHz PCM Float32Array.
 */
export async function decodeUploadedAudioFile(
  file: File,
  targetSampleRate = 44100,
): Promise<{ samples: Float32Array; durationSec: number }> {
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) {
    throw new Error('Web Audio API is not available in this browser.');
  }
  const ctx = new Ctx();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);

    // Downmix to mono
    const srcLen = decoded.length;
    const mono = new Float32Array(srcLen);
    const numChannels = decoded.numberOfChannels;
    for (let ch = 0; ch < numChannels; ch++) {
      const chData = decoded.getChannelData(ch);
      for (let i = 0; i < srcLen; i++) {
        mono[i] += chData[i] / numChannels;
      }
    }

    if (decoded.sampleRate === targetSampleRate) {
      return { samples: mono, durationSec: decoded.duration };
    }

    // Linear resample to targetSampleRate (44.1kHz)
    const ratio = decoded.sampleRate / targetSampleRate;
    const outLen = Math.max(1, Math.floor(srcLen / ratio));
    const resampled = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = mono[idx] ?? 0;
      const b = mono[Math.min(srcLen - 1, idx + 1)] ?? a;
      resampled[i] = a + (b - a) * frac;
    }
    return { samples: resampled, durationSec: decoded.duration };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Generates a seamless 8-second (lofi/tension) or 10-second (cinematic) studio music loop.
 */
function synthesizeLoopBuffer(
  track: Exclude<MusicTrackId, 'none' | 'custom'>,
  sampleRate: number,
): Float32Array {
  const loopSec = track === 'cinematic' ? 10 : 8;
  const len = Math.floor(loopSec * sampleRate);
  const out = new Float32Array(len);

  if (track === 'lofi') {
    // Warm Am9 -> Dm9 -> G13 -> Cmaj9 Rhodes pad + soft muted shaker pulse
    const chords = [
      [220.0, 261.63, 329.63, 392.0, 493.88], // Am9
      [146.83, 220.0, 261.63, 329.63, 349.23], // Dm9
      [196.0, 246.94, 293.66, 349.23, 440.0], // G13
      [130.81, 196.0, 246.94, 293.66, 329.63], // Cmaj9
    ];
    const barDur = loopSec / chords.length;

    let seed = 9187;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647) * 2 - 1;
    };

    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const barIdx = Math.min(chords.length - 1, Math.floor(t / barDur));
      const localT = t - barIdx * barDur;
      // Smooth envelope per bar so chord transitions are seamless & loop boundary clicks never occur
      const barEnv =
        Math.min(1, localT / 0.16) * Math.min(1, Math.max(0, (barDur - localT) / 0.18));

      const notes = chords[barIdx];
      let pad = 0;
      for (let n = 0; n < notes.length; n++) {
        const f = notes[n];
        pad +=
          Math.sin(2 * Math.PI * f * t) * 0.22 +
          Math.sin(2 * Math.PI * f * 2 * t) * 0.045;
      }

      // Soft warm sub bass
      const bass = Math.sin(2 * Math.PI * (notes[0] * 0.5) * t) * 0.2;

      // Subtle lo-fi brush pulse every 0.5s
      const beatT = t % 0.5;
      const brush = rand() * Math.exp(-beatT * 28) * 0.028;

      out[i] = Math.tanh((pad * barEnv * 0.55 + bass * barEnv + brush) * 0.65);
    }
  } else if (track === 'tension') {
    // Tactical suspense: deep D pedal + pulsing fifths + soft wooden tick pulse on 8th beats
    const rootNotes = [73.42, 73.42, 65.41, 69.3]; // D2, D2, C2, C#2
    const barDur = loopSec / rootNotes.length;

    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const barIdx = Math.min(rootNotes.length - 1, Math.floor(t / barDur));
      const localT = t - barIdx * barDur;
      const barEnv =
        Math.min(1, localT / 0.12) * Math.min(1, Math.max(0, (barDur - localT) / 0.14));

      const root = rootNotes[barIdx];
      const lfo = 0.55 + 0.45 * Math.sin(2 * Math.PI * 1.0 * t);
      const drone =
        Math.sin(2 * Math.PI * root * t) * 0.36 +
        Math.sin(2 * Math.PI * (root * 1.5) * t) * 0.18 +
        Math.sin(2 * Math.PI * (root * 2) * t) * 0.12;

      const eighthT = t % 0.5;
      const pulse =
        Math.sin(2 * Math.PI * 293.66 * eighthT) *
        Math.exp(-eighthT * 14) *
        0.14;

      const loopFade =
        Math.min(1, t / 0.06) * Math.min(1, Math.max(0, (loopSec - t) / 0.06));
      out[i] = Math.tanh((drone * lfo * barEnv + pulse) * loopFade * 0.72);
    }
  } else {
    // Grandmaster cinematic string pad (Dm -> Bb -> F -> C, 2.5s per bar = 10s loop)
    const chords = [
      [146.83, 220.0, 261.63, 349.23], // Dm7
      [116.54, 174.61, 233.08, 293.66], // Bbmaj7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [130.81, 196.0, 261.63, 329.63], // C
    ];
    const barDur = loopSec / chords.length;

    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const barIdx = Math.min(chords.length - 1, Math.floor(t / barDur));
      const localT = t - barIdx * barDur;
      const barEnv =
        Math.min(1, localT / 0.25) * Math.min(1, Math.max(0, (barDur - localT) / 0.25));

      const notes = chords[barIdx];
      let strings = 0;
      for (let n = 0; n < notes.length; n++) {
        const f = notes[n];
        // Detuned slow chorus layers for warm orchestral pad feel
        strings +=
          Math.sin(2 * Math.PI * f * t) * 0.22 +
          Math.sin(2 * Math.PI * (f * 1.003) * t) * 0.12 +
          Math.sin(2 * Math.PI * (f * 0.997) * t) * 0.12;
      }

      const swell = 0.7 + 0.3 * Math.sin(2 * Math.PI * 0.2 * t);
      out[i] = Math.tanh(strings * barEnv * swell * 0.55);
    }
  }

  return out;
}

const proceduralCache = new Map<string, Float32Array>();

/**
 * Returns mono PCM samples for the selected background music track, looped & faded cleanly
 * to match `totalDurationMs`.
 */
export function renderMusicBedSamples(
  track: MusicTrackId,
  totalDurationMs: number,
  sampleRate = 44100,
): Float32Array | null {
  if (track === 'none') return null;

  let source: Float32Array | null = null;
  if (track === 'custom') {
    if (!customMusicSamples || customMusicSamples.length === 0) return null;
    if (customMusicSampleRate === sampleRate) {
      source = customMusicSamples;
    } else {
      const ratio = customMusicSampleRate / sampleRate;
      const outLen = Math.max(1, Math.floor(customMusicSamples.length / ratio));
      const resampled = new Float32Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const idx = Math.min(customMusicSamples.length - 1, Math.floor(i * ratio));
        resampled[i] = customMusicSamples[idx];
      }
      source = resampled;
    }
  } else {
    const key = `${track}_${sampleRate}`;
    let cached = proceduralCache.get(key);
    if (!cached) {
      cached = synthesizeLoopBuffer(track, sampleRate);
      proceduralCache.set(key, cached);
    }
    source = cached;
  }

  if (!source || source.length === 0) return null;

  const totalSamples = Math.max(1, Math.ceil((totalDurationMs / 1000) * sampleRate));
  const out = new Float32Array(totalSamples);
  const fadeInSamples = Math.min(Math.floor(0.4 * sampleRate), Math.floor(totalSamples * 0.15));
  const fadeOutSamples = Math.min(Math.floor(1.2 * sampleRate), Math.floor(totalSamples * 0.25));

  for (let i = 0; i < totalSamples; i++) {
    let env = 1;
    if (i < fadeInSamples) {
      env *= i / Math.max(1, fadeInSamples);
    }
    if (i >= totalSamples - fadeOutSamples) {
      env *= Math.max(0, (totalSamples - i) / Math.max(1, fadeOutSamples));
    }
    out[i] = source[i % source.length] * env;
  }

  return out;
}

/**
 * Returns a seamless loop AudioBuffer for live Web Audio preview playback.
 */
export function getPreviewMusicLoopBuffer(
  ctx: AudioContext,
  track: MusicTrackId,
): AudioBuffer | null {
  if (track === 'none') return null;

  let source: Float32Array | null = null;
  if (track === 'custom') {
    if (!customMusicSamples || customMusicSamples.length === 0) return null;
    if (customMusicSampleRate === ctx.sampleRate) {
      source = customMusicSamples;
    } else {
      const ratio = customMusicSampleRate / ctx.sampleRate;
      const outLen = Math.max(1, Math.floor(customMusicSamples.length / ratio));
      const resampled = new Float32Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const idx = Math.min(customMusicSamples.length - 1, Math.floor(i * ratio));
        resampled[i] = customMusicSamples[idx];
      }
      source = resampled;
    }
  } else {
    const key = `${track}_${ctx.sampleRate}`;
    let cached = proceduralCache.get(key);
    if (!cached) {
      cached = synthesizeLoopBuffer(track, ctx.sampleRate);
      proceduralCache.set(key, cached);
    }
    source = cached;
  }

  if (!source || source.length === 0) return null;
  const buf = ctx.createBuffer(1, source.length, ctx.sampleRate);
  buf.getChannelData(0).set(source);
  return buf;
}
