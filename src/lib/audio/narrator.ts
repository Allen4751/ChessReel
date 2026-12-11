export function speakLiveCommentary(text: string, speed = 1): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const trimmed = text.trim();
  if (!trimmed) return;

  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(trimmed);
  utter.rate = Math.max(0.85, Math.min(1.5, 1.02 * Math.sqrt(speed)));
  utter.pitch = 1.0;
  utter.volume = 0.9;
  window.speechSynthesis.speak(utter);
}

export function stopLiveCommentary(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
}

export interface StudioVoiceClip {
  id: string;
  timeMs: number;
  wavBytes: Uint8Array;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Fetches server-synthesized Gemini TTS WAV clips for the hook and key moves.
 */
export async function fetchStudioNarrationClips(
  requests: Array<{ id: string; timeMs: number; text: string }>,
  voiceName: string,
  signal?: AbortSignal,
): Promise<StudioVoiceClip[]> {
  if (requests.length === 0) return [];

  const res = await fetch('/api/narrate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      voiceName,
      lines: requests.map((r) => ({ id: r.id, text: r.text })),
    }),
    signal,
  });

  const data = (await res.json()) as {
    clips?: Array<{ id: string; wavBase64: string }>;
    error?: string;
  };

  if (!res.ok) {
    throw new Error(data.error || 'Voice-over narration failed.');
  }

  const timeById = new Map(requests.map((r) => [r.id, r.timeMs]));
  return (data.clips ?? []).map((clip) => ({
    id: clip.id,
    timeMs: timeById.get(clip.id) ?? 0,
    wavBytes: base64ToUint8Array(clip.wavBase64),
  }));
}
