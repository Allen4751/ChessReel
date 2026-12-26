import type { FFmpeg } from '@ffmpeg/ffmpeg';
import type { ParsedGame, ReelSettings } from '../chess/types';
import { ensureSoundPackLoaded, renderAudioTrackWav } from '../audio/sounds';
import { acquireExportWakeLock } from '../native/bridge';
import { buildTimeline, getFrameStateAtTime } from '../render/animator';
import { getCanvasResolution, loadWatermarkLogo, renderFrame } from '../render/board';
import { loadPieceImages } from '../render/pieces';
import { exportWithWebCodecs, webCodecsAvailable } from './webcodecsExport';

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

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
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

  const exportStartedAt = performance.now();
  const releaseWakeLock = await acquireExportWakeLock();

  const wantsAudio =
    (settings.soundEnabled && settings.sfxVolume > 0) ||
    (settings.musicTrack !== 'none' && settings.musicVolume > 0);
  const buildWav = async (): Promise<Uint8Array> => {
    if (settings.soundEnabled && settings.sfxVolume > 0) {
      await ensureSoundPackLoaded(settings.soundPack);
    }
    return renderAudioTrackWav(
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
  };

  // Fast path: the device's own H.264 encoder (WebCodecs). Falls back to ffmpeg.wasm if unavailable or failing.
  if (webCodecsAvailable()) {
    let fastFfmpegFiles: string[] = [];
    let fastFfmpeg: FFmpeg | null = null;
    try {
      const [pieces, logoImage] = await Promise.all([
        loadPieceImages(settings.pieceSet),
        loadWatermarkLogo(settings.watermarkLogoDataUrl),
      ]);
      const wav = wantsAudio ? await buildWav() : null;
      const fast = await exportWithWebCodecs({
        game,
        settings,
        timeline,
        width,
        height,
        totalFrames,
        fps,
        pieces,
        logoImage,
        wav,
        onProgress,
        signal,
      });
      if (!fast) {
        onProgress({ stage: 'loading', percent: 6, message: 'This device has no fast video encoder. Using slower compatible mode...' });
      }
      if (fast) {
        let blob = fast.blob;
        if (wav && !fast.audioIncluded) {
          // This device cannot encode AAC: copy the finished video stream and add audio with ffmpeg (quick).
          onProgress({ stage: 'encoding', percent: 95, message: 'Adding sound...' });
          fastFfmpeg = await getFFmpeg();
          await fastFfmpeg.writeFile('fast_video.mp4', new Uint8Array(await blob.arrayBuffer()));
          await fastFfmpeg.writeFile('audio.wav', wav);
          fastFfmpegFiles = ['fast_video.mp4', 'audio.wav', 'fast_out.mp4'];
          const code = await fastFfmpeg.exec([
            '-i', 'fast_video.mp4', '-i', 'audio.wav',
            '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k',
            '-shortest', '-movflags', '+faststart', 'fast_out.mp4',
          ]);
          if (code !== 0) throw new Error('Audio mux failed');
          const out = await fastFfmpeg.readFile('fast_out.mp4');
          const outBytes = out instanceof Uint8Array ? out : new TextEncoder().encode(String(out));
          const copy = new Uint8Array(outBytes.byteLength);
          copy.set(outBytes);
          blob = new Blob([copy.buffer], { type: 'video/mp4' });
        }
        onProgress({ stage: 'done', percent: 100, message: `MP4 ready (fast encoder, ${Math.round((performance.now() - exportStartedAt) / 1000)}s).` });
        await releaseWakeLock();
        return blob;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        await releaseWakeLock();
        throw err;
      }
      console.warn('Fast export failed, falling back to the compatible encoder.', err);
      const why = err instanceof Error ? err.message : String(err);
      onProgress({ stage: 'loading', percent: 6, message: `Fast encoder unavailable (${why.slice(0, 60)}). Using slower compatible mode...` });
    } finally {
      if (fastFfmpeg) {
        for (const f of fastFfmpegFiles) {
          try {
            await fastFfmpeg.deleteFile(f);
          } catch {
            // ignore
          }
        }
      }
    }
  }
  else {
    onProgress({ stage: 'loading', percent: 6, message: 'Fast video encoder not supported here. Using slower compatible mode...' });
  }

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

    // 1. Render deterministic frames. Consecutive identical frames (the pauses between moves) are stored
    //    once and shown for several frames via ffmpeg's concat demuxer. That keeps memory and encode time
    //    flat even for very slow reels (e.g. 0.05x = 20,000+ frames of mostly still board).
    const uniqueFrames: Array<{ name: string; frames: number }> = [];
    let previousJpeg: Uint8Array | null = null;

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }

      const timeMs = (frameIdx / fps) * 1000;
      const frameState = getFrameStateAtTime(timeline, timeMs);
      renderFrame(ctx, width, height, game, timeline, frameState, settings, pieces, logoImage);

      const jpegBytes = await canvasToJpegBytes(canvas, 0.92);
      if (previousJpeg && bytesEqual(previousJpeg, jpegBytes)) {
        uniqueFrames[uniqueFrames.length - 1].frames += 1;
      } else {
        const fileName = `frame_${String(uniqueFrames.length).padStart(5, '0')}.jpg`;
        // writeFile transfers (detaches) the buffer, so keep a copy to compare the next frame against.
        const comparisonCopy = jpegBytes.slice();
        await ffmpeg.writeFile(fileName, jpegBytes);
        writtenFiles.push(fileName);
        uniqueFrames.push({ name: fileName, frames: 1 });
        previousJpeg = comparisonCopy;
      }

      if (frameIdx % 5 === 0 || frameIdx === totalFrames - 1) {
        const pct = 8 + Math.round(((frameIdx + 1) / totalFrames) * 54);
        onProgress({
          stage: 'rendering',
          percent: pct,
          message: `Rendering frame ${frameIdx + 1} of ${totalFrames}...`,
        });
      }
    }

    // ffconcat playlist: each unique image with its on-screen time; the last file is repeated because the
    // concat demuxer ignores the final duration.
    const playlist =
      'ffconcat version 1.0\n' +
      uniqueFrames.map((f) => `file '${f.name}'\nduration ${(f.frames / fps).toFixed(6)}\n`).join('') +
      `file '${uniqueFrames[uniqueFrames.length - 1].name}'\n`;
    await ffmpeg.writeFile('frames.ffconcat', new TextEncoder().encode(playlist));
    writtenFiles.push('frames.ffconcat');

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
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          'frames.ffconcat',
          '-i',
          'audio.wav',
          '-vf',
          `fps=${fps}`,
          '-frames:v',
          String(totalFrames),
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
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          'frames.ffconcat',
          '-vf',
          `fps=${fps}`,
          '-frames:v',
          String(totalFrames),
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
      message: `MP4 ready (compatible mode, ${Math.round((performance.now() - exportStartedAt) / 1000)}s).`,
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
