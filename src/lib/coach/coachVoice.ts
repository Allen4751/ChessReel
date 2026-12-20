import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { isNativeApp } from '../native/bridge';

/**
 * Converts chess SAN notation and eval shorthand into natural spoken English for Coach voice.
 */
export function formatTextForSpeech(rawText: string): string {
  return rawText
    .replace(/\bO-O-O\b/g, 'castles queenside')
    .replace(/\bO-O\b/g, 'castles kingside')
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

/**
 * Stops any currently speaking Coach voice immediately (native or web).
 */
export async function stopCoachSpeech(): Promise<void> {
  activeSpeakToken++;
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
        options?.onEnd?.();
      }
      return;
    } catch {
      // Fall through to Web Speech API fallback
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      const synth = window.speechSynthesis;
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
        if (token === activeSpeakToken) options?.onEnd?.();
      };
      utterance.onerror = () => {
        if (token === activeSpeakToken) options?.onEnd?.();
      };

      synth.speak(utterance);
      return;
    } catch {
      // ignore
    }
  }

  options?.onEnd?.();
}
