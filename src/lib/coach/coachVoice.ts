import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { isNativeApp } from '../native/bridge';

/**
 * Converts chess SAN notation and eval shorthand into natural spoken English for Coach voice.
 */
export function formatTextForSpeech(rawText: string): string {
  return rawText
    // Punctuation that TTS engines read aloud ("middle dot") or run through without a pause
    .replace(/\s*[·•]\s*/g, ', ')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/\bO-O-O\b/g, 'castles queenside')
    .replace(/\bO-O\b/g, 'castles kingside')
    // Disambiguated piece moves like Nbd2, R1e1, Nbxd2
    .replace(
      /\b([KQRBN])([a-h]|[1-8])(x?)([a-h][1-8])\b/g,
      (_, p: string, from: string, cap: string, sq: string) =>
        `${pieceWord(p)} from ${/[1-8]/.test(from) ? `rank ${from}` : `the ${from} file`} ${cap ? 'takes' : 'to'} ${sq}`,
    )
    // Captures like Bxe7 or dxe5
    .replace(/\b([KQRBN])x([a-h][1-8])\b/g, (_, p: string, sq: string) => `${pieceWord(p)} takes ${sq}`)
    .replace(/\b([a-h])x([a-h][1-8])\b/g, '$1 takes $2')
    // Promotions like e8=Q
    .replace(/\b([a-h][1-8])=([QRBN])\b/gi, (_, sq: string, p: string) => `${sq} promotes to ${pieceWord(p.toUpperCase())}`)
    // Standard piece moves like Nf3, Qd1, Bb5
    .replace(/\b([KQRBN])([a-h][1-8])([+#])?\b/g, (_, p: string, sq: string, sym?: string) => {
      const tail = sym === '#' ? ', checkmate' : sym === '+' ? ', check' : '';
      return `${pieceWord(p)} ${sq}${tail}`;
    })
    // Remaining + / # / M#
    .replace(/\bM(\d+)\b/g, 'mate in $1')
    .replace(/\+\+/g, '')
    .replace(/#/g, ', checkmate')
    .replace(/\+(?=\s|[.,!]|$)/g, ', check')
    .replace(/!!/g, '')
    .replace(/\?\?/g, '')
    .replace(/\?!/g, '')
    .replace(/!\?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pieceWord(letter: string): string {
  switch (letter) {
    case 'K':
      return 'king';
    case 'Q':
      return 'queen';
    case 'R':
      return 'rook';
    case 'B':
      return 'bishop';
    case 'N':
      return 'knight';
    default:
      return letter;
  }
}

let activeSpeakToken = 0;
/** onEnd callback of the utterance currently speaking, so a manual stop can still clear UI state. */
let pendingEndCallback: (() => void) | null = null;

function flushPendingEnd(): void {
  const cb = pendingEndCallback;
  pendingEndCallback = null;
  try {
    cb?.();
  } catch {
    // ignore UI callback errors
  }
}

/**
 * Stops any currently speaking Coach voice immediately (native or web).
 */
export async function stopCoachSpeech(): Promise<void> {
  activeSpeakToken++;
  // Interrupted utterances are ignored by the token check below, which previously left the
  // "Coach is speaking" indicator stuck on. Notify the UI that speech has ended.
  flushPendingEnd();
  if (isNativeApp()) {
    try {
      await TextToSpeech.stop();
    } catch {
      // ignore if unsupported
    }
    return;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

/**
 * Speaks Coach commentary aloud using native Android/iOS TextToSpeech inside Capacitor
 * or the browser Web Speech API on desktop/mobile web.
 */
export async function speakCoachText(
  text: string,
  options?: {
    onStart?: () => void;
    onEnd?: () => void;
  },
): Promise<void> {
  const spoken = formatTextForSpeech(text);
  if (!spoken) return;

  await stopCoachSpeech();
  const token = activeSpeakToken;

  // Exactly-once end notification; also registered so stopCoachSpeech() can flush it.
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    if (pendingEndCallback === end) pendingEndCallback = null;
    options?.onEnd?.();
  };
  pendingEndCallback = end;

  if (isNativeApp()) {
    try {
      options?.onStart?.();
      await TextToSpeech.speak({
        text: spoken,
        lang: 'en-US',
        rate: 1.0,
        pitch: 1.0,
        volume: 1.0,
        category: 'playback',
      });
      if (token === activeSpeakToken) {
        end();
      }
      return;
    } catch {
      // Fall through to Web Speech API fallback
      if (token !== activeSpeakToken) return;
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      const synth = window.speechSynthesis;

      // Chrome/Android WebView silently drops an utterance queued in the same tick as cancel().
      await new Promise<void>((resolve) => window.setTimeout(resolve, 60));
      if (token !== activeSpeakToken) return;

      const utterance = new SpeechSynthesisUtterance(spoken);
      utterance.lang = 'en-US';
      utterance.rate = 1.02;
      utterance.pitch = 1.0;

      const voices = synth.getVoices();
      const preferred =
        voices.find((v) => v.lang.startsWith('en') && /natural|google|samantha|daniel|neural/i.test(v.name)) ??
        voices.find((v) => v.lang.startsWith('en-US')) ??
        voices.find((v) => v.lang.startsWith('en'));
      if (preferred) {
        utterance.voice = preferred;
      }

      utterance.onstart = () => {
        if (token === activeSpeakToken) options?.onStart?.();
      };
      utterance.onend = () => {
        if (token === activeSpeakToken) end();
      };
      utterance.onerror = () => {
        if (token === activeSpeakToken) end();
      };

      synth.speak(utterance);
      return;
    } catch {
      // ignore
    }
  }

  end();
}
