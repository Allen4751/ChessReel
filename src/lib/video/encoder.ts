import type { FFmpeg } from '@ffmpeg/ffmpeg';
import type { ParsedGame, ReelSettings } from '../chess/types';
import { ensureSoundPackLoaded, renderAudioTrackWav } from '../audio/sounds';
import { acquireExportWakeLock } from '../native/bridge';
import { buildTimeline, getFrameStateAtTime } from '../render/animator';
import { getCanvasResolution, loadWatermarkLogo, renderFrame } from '../render/board';
import { loadPieceImages } from '../render/pieces';

export interface ExportProgress {
  stage: 'loading' | 'rendering' | 'encoding' | 'done';
  percent: number;
  message: string;
}

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadingPromise: Promise<FFmpeg> | null = null;

/**
 * Lazily loads ffmpeg.wasm from same-origin /ffmpeg/ assets so initial page load stays lightweight
 * and offline native Capacitor bundles work without remote CDNs.
 */
async function getFFmpeg(onLog?: (msg: string) => void): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegInstance.loaded) {
    return ffmpegInstance;
  }
  if (ffmpegLoadingPromise) {
    return ffmpegLoadingPromise;
  }

  ffmpegLoadingPromise = (async () => {
    const [{ FFmpeg: FFmpegClass }, { toBlobURL }] = await Promise.all([
      import('@ffmpeg/ffmpeg'),
      import('@ffmpeg/util'),
    ]);

    const ffmpeg = new FFmpegClass();
    if (onLog) {
      ffmpeg.on('log', ({ message }) => onLog(message));
    }

    const baseURL = `${window.location.origin}/ffmpeg`;
    try {
      const coreURL = await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript');
      const wasmURL = await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm');
      await ffmpeg.load({ coreURL, wasmURL });
    } catch {
      await ffmpeg.load({
        coreURL: `${baseURL}/ffmpeg-core.js`,
        wasmURL: `${baseURL}/ffmpeg-core.wasm`,
      });
    }

    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();

  try {
    return await ffmpegLoadingPromise;
  } catch (err) {
    ffmpegLoadingPromise = null;
    throw err;
  }
}

function canvasToJpegBytes(canvas: HTMLCanvasElement, quality = 0.92): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error('Failed to capture canvas frame.'));
          return;
        }
        const buf = await blob.arrayBuffer();
        resolve(new Uint8Array(buf));
      },
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Renders deterministic 30fps frames + board sound effects to H.264 MP4,
 * holding a device wake lock during encoding so mobile screens stay active.
 */
export async function exportGameToMp4(
  game: ParsedGame,
  settings: ReelSettings,
  onProgress: (progress: ExportProgress) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const fps = 30;
  const timeline = buildTimeline(game, settings);
  const { width, height } = getCanvasResolution(settings.aspectRatio, settings.exportQuality);
  const totalFrames = Math.max(1, Math.round((timeline.totalDurationMs / 1000) * fps));
  const exactVideoDurationMs = (totalFrames / fps) * 1000;

  onProgress({
    stage: 'loading',
    percent: 4,
    message: 'Loading video encoder engine...',
  });

  const releaseWakeLock = await acquireExportWakeLock();

  const writtenFiles: string[] = [];
  let ffmpeg: FFmpeg | null = null;

  try {
    const [loadedFfmpeg, pieces, logoImage] = await Promise.all([
      getFFmpeg(),
      loadPieceImages(settings.pieceSet),
      loadWatermarkLogo(settings.watermarkLogoDataUrl),
    ]);
    ffmpeg = loadedFfmpeg;

    if (signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for video rendering.');
    }

    // 1. Render deterministic frames
    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }

      const timeMs = (frameIdx / fps) * 1000;
      const frameState = getFrameStateAtTime(timeline, timeMs);
      renderFrame(ctx, width, height, game, timeline, frameState, settings, pieces, logoImage);

      const fileName = `frame_${String(frameIdx).padStart(5, '0')}.jpg`;
      const jpegBytes = await canvasToJpegBytes(canvas, 0.92);
      await ffmpeg.writeFile(fileName, jpegBytes);
      writtenFiles.push(fileName);

      if (frameIdx % 5 === 0 || frameIdx === totalFrames - 1) {
        const pct = 8 + Math.round(((frameIdx + 1) / totalFrames) * 54);
        onProgress({
          stage: 'rendering',
          percent: pct,
          message: `Rendering frame ${frameIdx + 1} of ${totalFrames}...`,
        });
      }
    }

    // 2. Write synthesized / sampled board sound + background music track if either is enabled
    const hasAudioTrack =
      (settings.soundEnabled && settings.sfxVolume > 0) ||
      (settings.musicTrack !== 'none' && settings.musicVolume > 0);

    if (hasAudioTrack) {
      if (settings.soundEnabled && settings.sfxVolume > 0) {
        await ensureSoundPackLoaded(settings.soundPack);
      }
      const wavBytes = renderAudioTrackWav(
        timeline.soundCues,
        exactVideoDurationMs,
        {
          soundEnabled: settings.soundEnabled,
          soundPack: settings.soundPack,
          sfxVolume: settings.sfxVolume,
          musicTrack: settings.musicTrack,
          musicVolume: settings.musicVolume,
        },
        44100,
      );
      await ffmpeg.writeFile('audio.wav', wavBytes);
      writtenFiles.push('audio.wav');
    }

    if (signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    // 3. Encode MP4 using libx264 + yuv420p + faststart for TikTok / Reels / Shorts / iOS Safari
    onProgress({
      stage: 'encoding',
      percent: 65,
      message: 'Encoding MP4 video...',
    });

    const progressHandler = ({ progress }: { progress: number }) => {
      const clamped = Math.max(0, Math.min(1, progress || 0));
      onProgress({
        stage: 'encoding',
        percent: 65 + Math.round(clamped * 32),
        message: `Encoding MP4 video (${Math.round(clamped * 100)}%)...`,
      });
    };
    ffmpeg.on('progress', progressHandler);

    const outputName = 'chessreel_output.mp4';
    writtenFiles.push(outputName);

    const args = hasAudioTrack
      ? [
          '-framerate',
          String(fps),
          '-start_number',
          '0',
          '-i',
          'frame_%05d.jpg',
          '-i',
          'audio.wav',
          '-r',
          String(fps),
          '-c:v',
          'libx264',
          '-pix_fmt',
          'yuv420p',
          '-preset',
          'ultrafast',
          '-crf',
          '21',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-shortest',
          '-movflags',
          '+faststart',
          outputName,
        ]
      : [
          '-framerate',
          String(fps),
          '-start_number',
          '0',
          '-i',
          'frame_%05d.jpg',
          '-r',
          String(fps),
          '-c:v',
          'libx264',
          '-pix_fmt',
          'yuv420p',
          '-preset',
          'ultrafast',
          '-crf',
          '21',
          '-movflags',
          '+faststart',
          outputName,
        ];

    const exitCode = await ffmpeg.exec(args);
    ffmpeg.off('progress', progressHandler);

    if (exitCode !== 0) {
      throw new Error(`Video encoder exited with code ${exitCode}.`);
    }

    const outputData = await ffmpeg.readFile(outputName);
    const bytes = outputData instanceof Uint8Array ? outputData : new TextEncoder().encode(String(outputData));
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'video/mp4' });

    onProgress({
      stage: 'done',
      percent: 100,
      message: 'MP4 ready to download.',
    });

    return blob;
  } finally {
    await releaseWakeLock();
    if (ffmpeg) {
      for (const file of writtenFiles) {
        try {
          await ffmpeg.deleteFile(file);
        } catch {
          // ignore cleanup errors
        }
      }
    }
  }
}
