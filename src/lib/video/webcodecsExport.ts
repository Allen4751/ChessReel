import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { ParsedGame, ReelSettings } from '../chess/types';
import type { Timeline } from '../render/animator';
import { getFrameStateAtTime } from '../render/animator';
import { renderFrame } from '../render/board';
import type { ExportProgress } from './encoder';

/**
 * Fast export path: frames go straight from the canvas to the device's own H.264 encoder (WebCodecs)
 * and are muxed to MP4 in JavaScript. This avoids encoding JPEGs and running x264 inside WebAssembly,
 * which is what made exports crawl.
 */

type RenderFrameArgs = Parameters<typeof renderFrame>;

export interface FastExportInput {
  game: ParsedGame;
  settings: ReelSettings;
  timeline: Timeline;
  width: number;
  height: number;
  totalFrames: number;
  fps: number;
  pieces: RenderFrameArgs[7];
  logoImage: RenderFrameArgs[8];
  /** 16-bit mono WAV produced by renderAudioTrackWav, or null for silent video. */
  wav: Uint8Array | null;
  onProgress: (p: ExportProgress) => void;
  signal?: AbortSignal;
}

export interface FastExportResult {
  blob: Blob;
  /** False when the video is silent only because this device cannot encode AAC (caller must mux audio). */
  audioIncluded: boolean;
}

export function webCodecsAvailable(): boolean {
  return (
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined' &&
    typeof VideoEncoder.isConfigSupported === 'function'
  );
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(0);
  });
}

async function pickVideoConfig(width: number, height: number, fps: number): Promise<VideoEncoderConfig | null> {
  const bitrate = Math.round(Math.max(3_000_000, Math.min(12_000_000, width * height * fps * 0.1)));
  const big = width * height > 1280 * 720;
  const codecs = big
    ? ['avc1.64002A', 'avc1.4D402A', 'avc1.640033', 'avc1.42E02A']
    : ['avc1.64001F', 'avc1.4D401F', 'avc1.42E01F', 'avc1.64002A'];
  for (const codec of codecs) {
    for (const hardwareAcceleration of ['no-preference', 'prefer-software'] as const) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        latencyMode: 'quality',
        hardwareAcceleration,
        avc: { format: 'avc' },
      };
      try {
        const res = await VideoEncoder.isConfigSupported(config);
        if (res.supported && res.config) return res.config;
      } catch {
        // try next
      }
    }
  }
  return null;
}

function wavToFloat(wav: Uint8Array): { samples: Float32Array; sampleRate: number } {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const sampleRate = view.getUint32(24, true);
  const count = Math.floor((wav.byteLength - 44) / 2);
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) samples[i] = view.getInt16(44 + i * 2, true) / 32768;
  return { samples, sampleRate };
}

export async function exportWithWebCodecs(input: FastExportInput): Promise<FastExportResult | null> {
  const { game, settings, timeline, width, height, totalFrames, fps, pieces, logoImage, wav, onProgress, signal } = input;

  const videoConfig = await pickVideoConfig(width, height, fps);
  if (!videoConfig) return null;

  let audioConfig: AudioEncoderConfig | null = null;
  let audio: { samples: Float32Array; sampleRate: number } | null = null;
  if (wav) {
    audio = wavToFloat(wav);
    if (typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
      const cfg: AudioEncoderConfig = {
        codec: 'mp4a.40.2',
        sampleRate: audio.sampleRate,
        numberOfChannels: 1,
        bitrate: 128_000,
      };
      try {
        const res = await AudioEncoder.isConfigSupported(cfg);
        if (res.supported) audioConfig = res.config ?? cfg;
      } catch {
        audioConfig = null;
      }
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) return null;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height, frameRate: fps },
    ...(audioConfig && audio
      ? { audio: { codec: 'aac' as const, numberOfChannels: 1, sampleRate: audio.sampleRate } }
      : {}),
    fastStart: 'in-memory',
  });

  let encodeError: unknown = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      encodeError = e;
    },
  });
  videoEncoder.configure(videoConfig);

  let audioEncoder: AudioEncoder | null = null;
  if (audioConfig && audio) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => {
        encodeError = e;
      },
    });
    audioEncoder.configure(audioConfig);
  }

  const frameDurationUs = Math.round(1_000_000 / fps);
  let lastFrame: VideoFrame | null = null;
  let lastKey = '';

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
      if (encodeError) throw encodeError;

      const timeMs = (i / fps) * 1000;
      const st = getFrameStateAtTime(timeline, timeMs);
      const key = [
        st.phase,
        st.activeMoveIndex,
        st.moveAnimProgress.toFixed(4),
        st.justLandedProgress.toFixed(4),
        st.introProgress.toFixed(4),
        st.outroProgress.toFixed(4),
        Math.round(width * st.progressRatio),
      ].join('|');

      const timestamp = i * frameDurationUs;
      let frame: VideoFrame;
      if (lastFrame && key === lastKey) {
        frame = new VideoFrame(lastFrame, { timestamp, duration: frameDurationUs });
      } else {
        renderFrame(ctx, width, height, game, timeline, st, settings, pieces, logoImage);
        frame = new VideoFrame(canvas, { timestamp, duration: frameDurationUs });
        lastFrame?.close();
        // Keep a pristine copy to repeat for still frames.
        lastFrame = new VideoFrame(frame, { timestamp, duration: frameDurationUs });
        lastKey = key;
      }
      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();

      while (videoEncoder.encodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 1));
        if (encodeError) throw encodeError;
      }

      if (i % 10 === 0 || i === totalFrames - 1) {
        onProgress({
          stage: 'rendering',
          percent: 8 + Math.round(((i + 1) / totalFrames) * 84),
          message: `Fast encoder: frame ${i + 1} of ${totalFrames}`,
        });
        await yieldToUi();
      }
    }

    lastFrame?.close();
    lastFrame = null;

    if (audioEncoder && audio) {
      const chunkSamples = audio.sampleRate; // 1 second per AudioData
      const maxSamples = Math.min(audio.samples.length, Math.ceil((totalFrames / fps) * audio.sampleRate));
      for (let off = 0; off < maxSamples; off += chunkSamples) {
        const len = Math.min(chunkSamples, maxSamples - off);
        const data = new AudioData({
          format: 'f32',
          sampleRate: audio.sampleRate,
          numberOfFrames: len,
          numberOfChannels: 1,
          timestamp: Math.round((off / audio.sampleRate) * 1_000_000),
          data: audio.samples.slice(off, off + len),
        });
        audioEncoder.encode(data);
        data.close();
      }
    }

    onProgress({ stage: 'encoding', percent: 94, message: 'Finishing MP4...' });
    await videoEncoder.flush();
    if (audioEncoder) await audioEncoder.flush();
    if (encodeError) throw encodeError;
    muxer.finalize();

    return {
      blob: new Blob([target.buffer], { type: 'video/mp4' }),
      audioIncluded: Boolean(audioEncoder),
    };
  } finally {
    lastFrame?.close();
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
      if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // ignore
    }
  }
}
