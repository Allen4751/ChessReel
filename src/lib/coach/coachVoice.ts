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
    .replace(/\b([KQRBN])([a-h][1-8])([+#])?(?![a-h0-9])/g, (_, p: string, sq: string, sym?: string) => {
      const tail = sym === '#' ? ', checkmate' : sym === '+' ? ' with check' : '';
      return `${pieceWord(p)} to ${sq}${tail}`;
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

const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

/**
 * Turns the on-screen commentary into something a person would actually say:
 * no eval numbers, no bracketed move lists read like code, squares as "e four", and short sentences.
 */
export function humanizeForSpeech(rawText: string): string {
  let t = rawText
    // "(+1.9)" style evals and bare "+1.9" / "-0.4"
    .replace(/\(?\s*[+-]\d+(?:\.\d+)?\s*\)?/g, ' ')
    // Parenthesised lines like "(Qb8+ Nxb8 Rd8#)" become a spoken sequence
    .replace(/\(([^)]*)\)/g, (_, inner: string) => {
      const moves = inner.trim().split(/\s+/).filter(Boolean);
      return moves.length > 1 ? `, for example ${moves.join(', then ')}, ` : `, ${inner}, `;
    })
    .replace(/\bStockfish(?:'s)?\s*#?1 choice\b/gi, 'the top engine move')
    .replace(/\bwin chance\b/gi, 'chances');

  t = formatTextForSpeech(t);

  // Squares: "e4" -> "e four" (stops engines reading "E 4" / "e-4" inconsistently)
  t = t.replace(/\b([a-h])([1-8])\b/g, (_, f: string, r: string) => `${f} ${DIGIT_WORDS[Number(r)]}`);
  // "mate in 3" -> "mate in three"
  t = t.replace(/\b(mate in|in) (\d)\b/gi, (_, w: string, d: string) => `${w} ${DIGIT_WORDS[Number(d)] ?? d}`);
  // "1.5 pawns" -> "one point five pawns"
  t = t.replace(/\b(\d+)\.(\d)\b/g, (_, a: string, b: string) => `${a} point ${b}`);

  return t.replace(/,\s*([.!?])/g, '$1').replace(/\s+,/g, ',').replace(/,\s*,/g, ',').replace(/\s+/g, ' ').trim();
}

/** Splits into short sentences so the engine resets its intonation like a human pausing for breath. */
function splitSentences(text: string): string[] {
  const parts = text.match(/[^.!?]+[.!?]*/g) ?? [text];
  const out: string[] = [];
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    if (part.length < 14 && out.length > 0) out[out.length - 1] += ` ${part}`;
    else out.push(part);
  }
  return out;
}

type NamedVoice = { name: string; lang: string; localService?: boolean };

/** Higher is more natural-sounding. Neural/network voices beat compact on-device robot voices. */
function voiceScore(v: NamedVoice): number {
  if (!/^en[-_]/i.test(v.lang) && !/^en$/i.test(v.lang)) return -100;
  let score = 0;
  const n = v.name;
  if (/neural|natural|online|premium|enhanced|studio|wavenet/i.test(n)) score += 60;
  if (/network/i.test(n)) score += 45;
  if (/google/i.test(n)) score += 25;
  if (/samantha|ava|allison|evan|nathan|zoe|daniel|aria|jenny|guy|libby|ryan|sonia|moira|serena|karen/i.test(n)) score += 20;
  if (/en[-_]us|en[-_]gb/i.test(v.lang)) score += 8;
  if (/espeak|compact|robot|novelty|zarvox|trinoids|bad news|whisper|bells|boing|cellos/i.test(n)) score -= 80;
  if (v.localService === false) score += 10;
  return score;
}

async function loadWebVoices(): Promise<SpeechSynthesisVoice[]> {
  const synth = window.speechSynthesis;
  let voices = synth.getVoices();
  if (voices.length > 0) return voices;
  await new Promise<void>((resolve) => {
    const done = () => {
      synth.removeEventListener('voiceschanged', done);
      resolve();
    };
    synth.addEventListener('voiceschanged', done);
    window.setTimeout(done, 900);
  });
  voices = synth.getVoices();
  return voices;
}

let nativeVoiceIndex: number | null | undefined;
async function pickNativeVoice(): Promise<number | undefined> {
  if (nativeVoiceIndex !== undefined) return nativeVoiceIndex ?? undefined;
  try {
    const { voices } = await TextToSpeech.getSupportedVoices();
    let best = -1;
    let bestScore = 0;
    voices.forEach((v, i) => {
      const sc = voiceScore({ name: `${v.name ?? ''} ${v.voiceURI ?? ''}`, lang: v.lang ?? '' });
      if (sc > bestScore) {
        bestScore = sc;
        best = i;
      }
    });
    nativeVoiceIndex = best >= 0 ? best : null;
  } catch {
    nativeVoiceIndex = null;
  }
  return nativeVoiceIndex ?? undefined;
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
  const spoken = humanizeForSpeech(text);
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
      const voice = await pickNativeVoice();
      for (const sentence of splitSentences(spoken)) {
        if (token !== activeSpeakToken) return;
        await TextToSpeech.speak({
          text: sentence,
          lang: 'en-US',
          rate: 0.96,
          pitch: 1.0,
          volume: 1.0,
          category: 'playback',
          ...(voice !== undefined ? { voice } : {}),
        });
      }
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

      const voices = await loadWebVoices();
      if (token !== activeSpeakToken) return;
      const preferred = [...voices].sort((a, b) => voiceScore(b) - voiceScore(a))[0];
      const sentences = splitSentences(spoken);

      sentences.forEach((sentence, idx) => {
        const utterance = new SpeechSynthesisUtterance(sentence);
        utterance.lang = 'en-US';
        utterance.rate = 0.97;
        utterance.pitch = 1.0;
        if (preferred && voiceScore(preferred) > 0) utterance.voice = preferred;
        if (idx === 0) {
          utterance.onstart = () => {
            if (token === activeSpeakToken) options?.onStart?.();
          };
        }
        const last = idx === sentences.length - 1;
        utterance.onend = () => {
          if (last && token === activeSpeakToken) end();
        };
        utterance.onerror = () => {
          if (token === activeSpeakToken) end();
        };
        synth.speak(utterance);
      });
      return;
    } catch {
      // ignore
    }
  }

  end();
}
