import type { FFmpeg } from '@ffmpeg/ffmpeg';
import type { ParsedGame, ReelSettings } from '../chess/types';
import { fetchStudioNarrationClips, type StudioVoiceClip } from '../audio/narrator';
import { renderAudioTrackWav } from '../audio/sounds';
import { buildTimeline, getFrameStateAtTime } from '../render/animator';
import { getCanvasResolution, renderFrame } from '../render/board';
import { loadPieceImages } from '../render/pieces';

export interface ExportProgress {
  stage: 'loading' | 'rendering' | 'encoding' | 'done';
  percent: number;
  message: string;
}

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadingPromise: Promise<FFmpeg> | null = null;

/**
 * Lazily loads ffmpeg.wasm from same-origin /ffmpeg/ assets so initial page load stays lightweight.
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
    const coreURL = await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript');
    const wasmURL = await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm');

    await ffmpeg.load({ coreURL, wasmURL });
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
 * Picks up to 12 spaced narration cues (hook + dramatic moments + checkmate) so TTS stays concise and avoids overlap.
 */
function selectVoiceCues(timeline: ReturnType<typeof buildTimeline>) {
  const chosen: Array<{ id: string; timeMs: number; text: string }> = [];
  let lastCueMs = -9999;

  for (const cue of timeline.narrationCues) {
    const isHookOrFinal =
      cue.moveIndex === -1 || cue.moveIndex === timeline.activeMoves.length - 1;
    const move = cue.moveIndex >= 0 ? timeline.activeMoves[cue.moveIndex] : null;
    const isImportant = isHookOrFinal || Boolean(move?.isExciting || move?.comment || move?.badge);

    if (isImportant && cue.timeMs - lastCueMs >= 1600) {
      chosen.push({
        id: `cue_${cue.moveIndex}`,
        timeMs: cue.timeMs,
        text: cue.text,
      });
      lastCueMs = cue.timeMs;
      if (chosen.length >= 12) break;
    }
  }

  return chosen;
}

/**
 * Renders deterministic 30fps frames + synthesized audio (and optional studio voice-over) to H.264 MP4.
 */
export async function exportGameToMp4(
  game: ParsedGame,
  settings: ReelSettings,
  onProgress: (progress: ExportProgress) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const fps = 30;
  const timeline = buildTimeline(game, settings);
  const { width, height } = getCanvasResolution(settings.aspectRatio);
  const totalFrames = Math.max(1, Math.ceil((timeline.totalDurationMs / 1000) * fps));

  onProgress({
    stage: 'loading',
    percent: 4,
    message: 'Loading video encoder engine...',
  });

  const [ffmpeg, pieces] = await Promise.all([
    getFFmpeg(),
    loadPieceImages(settings.pieceSet),
  ]);

  if (signal?.aborted) {
    throw new DOMException('Export cancelled', 'AbortError');
  }

  let voiceClips: StudioVoiceClip[] = [];
  if (settings.voiceOverEnabled && settings.voiceMode === 'studio') {
    const selectedCues = selectVoiceCues(timeline);
    if (selectedCues.length > 0) {
      onProgress({
        stage: 'loading',
        percent: 8,
        message: 'Generating studio voice-over narration...',
      });
      voiceClips = await fetchStudioNarrationClips(selectedCues, settings.voiceName, signal);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for video rendering.');
  }

  const writtenFiles: string[] = [];

  try {
    // 1. Render deterministic frames
    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }

      const timeMs = (frameIdx / fps) * 1000;
      const frameState = getFrameStateAtTime(timeline, timeMs);
      renderFrame(ctx, width, height, game, timeline, frameState, settings, pieces);

      const fileName = `frame_${String(frameIdx).padStart(5, '0')}.jpg`;
      const jpegBytes = await canvasToJpegBytes(canvas, 0.92);
      await ffmpeg.writeFile(fileName, jpegBytes);
      writtenFiles.push(fileName);

      if (frameIdx % 5 === 0 || frameIdx === totalFrames - 1) {
        const pct = 12 + Math.round(((frameIdx + 1) / totalFrames) * 50);
        onProgress({
          stage: 'rendering',
          percent: pct,
          message: `Rendering frame ${frameIdx + 1} of ${totalFrames}...`,
        });
      }
    }

    // 2. Write synthesized board sound + optional studio voice track
    const hasAudio = settings.soundEnabled || voiceClips.length > 0;
    if (hasAudio) {
      const soundCues = settings.soundEnabled ? timeline.soundCues : [];
      const wavBytes = renderAudioTrackWav(
        soundCues,
        timeline.totalDurationMs,
        44100,
        voiceClips,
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

    const args = hasAudio
      ? [
          '-framerate',
          String(fps),
          '-i',
          'frame_%05d.jpg',
          '-i',
          'audio.wav',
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
          '-i',
          'frame_%05d.jpg',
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
    for (const file of writtenFiles) {
      try {
        await ffmpeg.deleteFile(file);
      } catch {
        // ignore cleanup errors
      }
    }
  }
}
