import type { MusicTrackId, SoundPackId } from '../chess/types';
import type { SoundCue } from '../render/animator';
import { getPreviewMusicLoopBuffer, renderMusicBedSamples } from './music';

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

const LOCAL_CHESSCOM_SOUND_URLS: Record<SoundCue['kind'], string> = {
  move: '/sounds/move-self.mp3',
  capture: '/sounds/capture.mp3',
  castle: '/sounds/castle.mp3',
  check: '/sounds/move-check.mp3',
  checkmate: '/sounds/game-end.mp3',
};

const REMOTE_CHESSCOM_SOUND_URLS: Record<SoundCue['kind'], string> = {
  move: 'https://www.chess.com/bundles/web/sounds/move-self.mp3',
  capture: 'https://www.chess.com/bundles/web/sounds/capture.mp3',
  castle: 'https://www.chess.com/bundles/web/sounds/castle.mp3',
  check: 'https://www.chess.com/bundles/web/sounds/move-check.mp3',
  checkmate: 'https://www.chess.com/bundles/web/sounds/game-end.mp3',
};

// Cached decoded mono 44.1kHz PCM samples (with leading MP3 encoder silence trimmed)
const chessComSampleCache = new Map<SoundCue['kind'], Float32Array>();
let chessComLoadPromise: Promise<boolean> | null = null;

function resampleMono(input: Float32Array, srcRate: number, dstRate: number): Float32Array {
  if (srcRate === dstRate) return input;
  const ratio = srcRate / dstRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = input[idx] ?? 0;
    const b = input[Math.min(input.length - 1, idx + 1)] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

function trimLeadingSilence(samples: Float32Array, sampleRate: number): Float32Array {
  const preRoll = Math.floor(0.0015 * sampleRate); // keep 1.5ms clean pre-attack
  let onset = 0;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) > 0.014) {
      onset = Math.max(0, i - preRoll);
      break;
    }
  }
  return onset > 0 ? samples.slice(onset) : samples;
}

/**
 * Decodes the Chess.com wooden sound pack from bundled local `/sounds/*.mp3` assets
 * (working completely offline in Capacitor iOS/Android and browsers), falling back to CDN
 * or physical wood synthesis if unavailable.
 */
export async function ensureSoundPackLoaded(pack: SoundPackId): Promise<boolean> {
  if (pack !== 'chesscom-audio') return true;
  if (chessComSampleCache.size === 5) return true;
  if (chessComLoadPromise) return chessComLoadPromise;

  chessComLoadPromise = (async () => {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return false;

    const decodeCtx = new Ctx();
    try {
      const kinds = Object.keys(LOCAL_CHESSCOM_SOUND_URLS) as Array<SoundCue['kind']>;
      await Promise.all(
        kinds.map(async (kind) => {
          if (chessComSampleCache.has(kind)) return;
          let buf: ArrayBuffer | null = null;

          try {
            const localResp = await fetch(LOCAL_CHESSCOM_SOUND_URLS[kind]);
            if (localResp.ok) {
              buf = await localResp.arrayBuffer();
            }
          } catch {
            // Try remote CDN fallback
          }

          if (!buf) {
            const remoteResp = await fetch(REMOTE_CHESSCOM_SOUND_URLS[kind], { mode: 'cors' });
            if (!remoteResp.ok) throw new Error(`HTTP ${remoteResp.status}`);
            buf = await remoteResp.arrayBuffer();
          }

          const decoded = await decodeCtx.decodeAudioData(buf);
          const mono = new Float32Array(decoded.length);
          const chCount = decoded.numberOfChannels;
          for (let ch = 0; ch < chCount; ch++) {
            const chData = decoded.getChannelData(ch);
            for (let i = 0; i < decoded.length; i++) {
              mono[i] += chData[i] / chCount;
            }
          }

          const at44k = resampleMono(mono, decoded.sampleRate, 44100);
          const trimmed = trimLeadingSilence(at44k, 44100);
          chessComSampleCache.set(kind, trimmed);
        }),
      );
      return chessComSampleCache.size > 0;
    } catch {
      return false;
    } finally {
      await decodeCtx.close().catch(() => {});
    }
  })();

  const ok = await chessComLoadPromise;
  if (!ok) {
    chessComLoadPromise = null;
  }
  return ok;
}

/**
 * Calibrated physical modal hardwood knock (zero white-noise hiss, zero electronic beep):
 * smooth 0.9ms Staunton base-on-board compression impulse driving tightly damped
 * wood cavity resonances (465Hz, 690Hz, 925Hz) over a dry ~26ms decay.
 */
function createStauntonWoodTap(
  sampleRate: number,
  options: {
    durationSec: number;
    modeA: number;
    modeB: number;
    modeC: number;
    decayRate: number;
    gain: number;
  },
): Float32Array {
  const len = Math.floor(options.durationSec * sampleRate);
  const out = new Float32Array(len);

  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;

    // Smooth ~0.9ms physical compression + rebound pulse (no noisy white hiss)
    const impact =
      t < 0.0009
        ? -Math.sin((Math.PI * t) / 0.0009) * 0.42
        : t < 0.0016
          ? Math.sin((Math.PI * (t - 0.0009)) / 0.0007) * 0.55
          : 0;

    // Tightly damped wooden board & weighted piece modes
    const envA = Math.exp(-t * options.decayRate);
    const envB = Math.exp(-t * options.decayRate * 1.32);
    const envC = Math.exp(-t * options.decayRate * 1.75);

    const body =
      Math.sin(2 * Math.PI * options.modeA * t + 0.15) * 0.46 * envA +
      Math.sin(2 * Math.PI * options.modeB * t + 0.6) * 0.34 * envB +
      Math.sin(2 * Math.PI * options.modeC * t + 1.1) * 0.38 * envC;

    const fadeIn = Math.min(1, t / 0.00035);
    out[i] = Math.tanh((impact + body * fadeIn) * options.gain);
  }

  return out;
}

function addAtOffset(
  target: Float32Array,
  src: Float32Array,
  offsetSec: number,
  sampleRate: number,
  scale = 1,
) {
  const start = Math.floor(offsetSec * sampleRate);
  for (let i = 0; i < src.length && start + i < target.length; i++) {
    if (start + i >= 0) {
      target[start + i] += src[i] * scale;
    }
  }
}

/**
 * Generates deterministic mono PCM samples (-1..1) modeled strictly after real Staunton wooden taps.
 */
function synthesizeStudioWoodCue(kind: SoundCue['kind'], sampleRate: number): Float32Array {
  const durationSec =
    kind === 'checkmate' ? 0.18 : kind === 'castle' ? 0.14 : kind === 'capture' ? 0.065 : 0.055;
  const len = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(len);

  if (kind === 'move') {
    const tap = createStauntonWoodTap(sampleRate, {
      durationSec: 0.045,
      modeA: 465,
      modeB: 690,
      modeC: 925,
      decayRate: 135,
      gain: 0.92,
    });
    addAtOffset(out, tap, 0, sampleRate, 1.0);
  } else if (kind === 'capture') {
    const clack = createStauntonWoodTap(sampleRate, {
      durationSec: 0.036,
      modeA: 620,
      modeB: 1180,
      modeC: 1460,
      decayRate: 165,
      gain: 0.85,
    });
    const thock = createStauntonWoodTap(sampleRate, {
      durationSec: 0.05,
      modeA: 455,
      modeB: 720,
      modeC: 940,
      decayRate: 120,
      gain: 0.96,
    });
    addAtOffset(out, clack, 0, sampleRate, 0.88);
    addAtOffset(out, thock, 0.011, sampleRate, 0.95);
  } else if (kind === 'castle') {
    const kingTap = createStauntonWoodTap(sampleRate, {
      durationSec: 0.045,
      modeA: 430,
      modeB: 610,
      modeC: 760,
      decayRate: 130,
      gain: 0.88,
    });
    const rookTap = createStauntonWoodTap(sampleRate, {
      durationSec: 0.045,
      modeA: 475,
      modeB: 690,
      modeC: 925,
      decayRate: 135,
      gain: 0.92,
    });
    addAtOffset(out, kingTap, 0, sampleRate, 0.92);
    addAtOffset(out, rookTap, 0.074, sampleRate, 1.0);
  } else if (kind === 'check') {
    // Crisp, dry high-tension wood knock (zero synthetic tone ring)
    const checkTap = createStauntonWoodTap(sampleRate, {
      durationSec: 0.05,
      modeA: 680,
      modeB: 960,
      modeC: 1045,
      decayRate: 118,
      gain: 0.95,
    });
    addAtOffset(out, checkTap, 0, sampleRate, 1.0);
  } else if (kind === 'checkmate') {
    const slam = createStauntonWoodTap(sampleRate, {
      durationSec: 0.06,
      modeA: 420,
      modeB: 680,
      modeC: 1020,
      decayRate: 95,
      gain: 1.05,
    });
    const echoTap = createStauntonWoodTap(sampleRate, {
      durationSec: 0.05,
      modeA: 520,
      modeB: 780,
      modeC: 1040,
      decayRate: 110,
      gain: 0.72,
    });
    addAtOffset(out, slam, 0, sampleRate, 1.0);
    addAtOffset(out, echoTap, 0.058, sampleRate, 0.78);
  }

  for (let i = 0; i < len; i++) {
    out[i] = Math.tanh(out[i]);
  }
  return out;
}

function getCueSamples(
  kind: SoundCue['kind'],
  sampleRate: number,
  pack: SoundPackId,
): Float32Array {
  if (pack === 'chesscom-audio') {
    const cached44k = chessComSampleCache.get(kind);
    if (cached44k) {
      return resampleMono(cached44k, 44100, sampleRate);
    }
  }
  return synthesizeStudioWoodCue(kind, sampleRate);
}

const liveBufferCache = new Map<string, AudioBuffer>();
let musicSourceNode: AudioBufferSourceNode | null = null;
let musicGainNode: GainNode | null = null;
let activeMusicTrack: MusicTrackId | null = null;

/**
 * Plays a wooden chess sound effect during live browser preview.
 */
export function playSoundCue(
  kind: SoundCue['kind'],
  volume = 0.85,
  pack: SoundPackId = 'chesscom-audio',
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const hasLoadedExternal = pack === 'chesscom-audio' && chessComSampleCache.has(kind);
  const effectivePack: SoundPackId = hasLoadedExternal ? 'chesscom-audio' : 'studio-wood';
  const cacheKey = `${effectivePack}_${kind}_${ctx.sampleRate}`;

  if (pack === 'chesscom-audio' && !hasLoadedExternal) {
    void ensureSoundPackLoaded('chesscom-audio');
  }

  let buffer = liveBufferCache.get(cacheKey);
  if (!buffer) {
    const samples = getCueSamples(kind, ctx.sampleRate, effectivePack);
    buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buffer.getChannelData(0).set(samples);
    liveBufferCache.set(cacheKey, buffer);
  }

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = Math.max(0, Math.min(1, volume));
  src.connect(gain);
  gain.connect(ctx.destination);
  src.start();
}

export function startPreviewMusic(
  track: MusicTrackId,
  volume: number,
  offsetSec = 0,
): void {
  stopPreviewMusic();
  if (track === 'none') return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const buffer = getPreviewMusicLoopBuffer(ctx, track);
  if (!buffer) return;

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;

  const gain = ctx.createGain();
  gain.gain.value = Math.max(0, Math.min(1, volume)) * 0.45;
  src.connect(gain);
  gain.connect(ctx.destination);

  const loopOffset = buffer.duration > 0 ? offsetSec % buffer.duration : 0;
  src.start(0, Math.max(0, loopOffset));

  musicSourceNode = src;
  musicGainNode = gain;
  activeMusicTrack = track;
}

export function updatePreviewMusicVolume(volume: number): void {
  if (musicGainNode && audioCtx) {
    musicGainNode.gain.setTargetAtTime(
      Math.max(0, Math.min(1, volume)) * 0.45,
      audioCtx.currentTime,
      0.04,
    );
  }
}

export function getActivePreviewMusicTrack(): MusicTrackId | null {
  return activeMusicTrack;
}

export function stopPreviewMusic(): void {
  if (musicSourceNode) {
    try {
      musicSourceNode.stop();
      musicSourceNode.disconnect();
    } catch {
      // ignore already-stopped errors
    }
    musicSourceNode = null;
  }
  if (musicGainNode) {
    try {
      musicGainNode.disconnect();
    } catch {
      // ignore
    }
    musicGainNode = null;
  }
  activeMusicTrack = null;
}

/**
 * Renders the complete timeline's sound cues + background music into a 16-bit mono PCM WAV file.
 */
export function renderAudioTrackWav(
  cues: SoundCue[],
  totalDurationMs: number,
  options: {
    soundEnabled: boolean;
    soundPack: SoundPackId;
    sfxVolume: number;
    musicTrack: MusicTrackId;
    musicVolume: number;
  },
  sampleRate = 44100,
): Uint8Array {
  const totalSamples = Math.max(1, Math.ceil((totalDurationMs / 1000) * sampleRate));
  const mix = new Float32Array(totalSamples);

  if (options.musicTrack !== 'none' && options.musicVolume > 0) {
    const musicSamples = renderMusicBedSamples(options.musicTrack, totalDurationMs, sampleRate);
    if (musicSamples) {
      const musicGain = Math.max(0, Math.min(1, options.musicVolume)) * 0.45;
      for (let i = 0; i < totalSamples && i < musicSamples.length; i++) {
        mix[i] += musicSamples[i] * musicGain;
      }
    }
  }

  if (options.soundEnabled && options.sfxVolume > 0) {
    const cueCache = new Map<SoundCue['kind'], Float32Array>();
    const sfxGain = Math.max(0, Math.min(1, options.sfxVolume));

    for (const cue of cues) {
      let samples = cueCache.get(cue.kind);
      if (!samples) {
        samples = getCueSamples(cue.kind, sampleRate, options.soundPack);
        cueCache.set(cue.kind, samples);
      }
      const offset = Math.floor((cue.timeMs / 1000) * sampleRate);
      for (let i = 0; i < samples.length && offset + i < totalSamples; i++) {
        if (offset + i >= 0) {
          mix[offset + i] += samples[i] * sfxGain;
        }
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
    const s = Math.tanh(mix[i]);
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}
