export interface EngineEvaluation {
  /** Evaluation in centipawns from the side-to-move's perspective (or clamped mate score) */
  scoreCp: number;
  /** Mate in N moves from side-to-move's perspective (+N = side to move mates, -N = gets mated) */
  mateIn?: number;
  /** Best move in UCI format, e.g. 'e2e4', 'e7e8q' */
  bestMoveUci?: string;
  /** Principal variation moves in UCI format */
  pvUci: string[];
  depth: number;
}

const STOCKFISH_SCRIPT_URL = '/stockfish/stockfish-19-lite-single.js';
const MATE_CP = 10000;

function parseInfoLine(line: string): Partial<EngineEvaluation> | null {
  if (!line.startsWith('info ') || !line.includes(' score ')) return null;
  // Bound scores are partial aspiration-window results, not real evaluations — ignore them
  if (/\s(lowerbound|upperbound)\b/.test(line)) return null;
  // Only accept primary line (MultiPV 1 or omitted)
  const mpvMatch = line.match(/\bmultipv\s+(\d+)/);
  if (mpvMatch && mpvMatch[1] !== '1') return null;

  const depthMatch = line.match(/\bdepth\s+(\d+)/);
  const cpMatch = line.match(/\bscore\s+cp\s+(-?\d+)/);
  const mateMatch = line.match(/\bscore\s+mate\s+(-?\d+)/);
  const pvMatch = line.match(/\bpv\s+([a-h1-8qrbn\s]+)/i);

  const result: Partial<EngineEvaluation> = {};
  if (depthMatch) {
    result.depth = Number(depthMatch[1]);
  }
  if (mateMatch) {
    const mateIn = Number(mateMatch[1]);
    result.mateIn = mateIn;
    result.scoreCp = mateIn >= 0 ? MATE_CP - Math.abs(mateIn) * 10 : -MATE_CP + Math.abs(mateIn) * 10;
  } else if (cpMatch) {
    result.scoreCp = Number(cpMatch[1]);
    result.mateIn = undefined;
  }
  if (pvMatch) {
    result.pvUci = pvMatch[1]
      .trim()
      .split(/\s+/)
      .filter((t) => /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(t));
    if (result.pvUci.length > 0) {
      result.bestMoveUci = result.pvUci[0];
    }
  }
  return result;
}

/**
 * Single-threaded Stockfish 19 WASM runner hosted in a dedicated Web Worker.
 * Requires zero COOP/COEP headers or SharedArrayBuffer — runs offline in mobile WebViews and browsers.
 */
export class StockfishRunner {
  private worker: Worker | null = null;
  private ready = false;
  private messageHandler: ((line: string) => void) | null = null;
  private initPromise: Promise<void> | null = null;

  async init(): Promise<void> {
    if (this.ready && this.worker) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve, reject) => {
      if (typeof Worker === 'undefined') {
        reject(new Error('Web Workers are not available in this environment.'));
        return;
      }

      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          this.terminate();
          reject(new Error('Stockfish engine timed out while initializing.'));
        }
      }, 20000);

      try {
        const worker = new Worker(STOCKFISH_SCRIPT_URL);
        this.worker = worker;

        let gotUciOk = false;

        worker.onmessage = (event: MessageEvent) => {
          const raw = typeof event.data === 'string' ? event.data : String(event.data ?? '');
          const lines = raw.split(/\r?\n/);
          for (const line of lines) {
            if (!line) continue;
            if (!gotUciOk && line === 'uciok') {
              gotUciOk = true;
              worker.postMessage('setoption name Hash value 16');
              worker.postMessage('isready');
              continue;
            }
            if (!settled && line === 'readyok') {
              settled = true;
              this.ready = true;
              window.clearTimeout(timer);
              resolve();
              continue;
            }
            this.messageHandler?.(line);
          }
        };

        worker.onerror = (err) => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            this.terminate();
            reject(new Error(err.message || 'Stockfish worker failed to load.'));
          }
        };

        worker.postMessage('uci');
      } catch (err) {
        settled = true;
        window.clearTimeout(timer);
        reject(err instanceof Error ? err : new Error('Failed to start Stockfish worker.'));
      }
    });

    return this.initPromise;
  }

  newGame(): void {
    if (this.worker && this.ready) {
      this.worker.postMessage('ucinewgame');
    }
  }

  /**
   * Stops any in-flight search and waits until the engine has flushed its output.
   * Without this, the trailing `bestmove` of a cancelled/timed-out search can arrive
   * during the NEXT search and resolve it instantly with an empty evaluation.
   */
  private syncEngine(): Promise<void> {
    const worker = this.worker;
    if (!worker) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => {
        if (this.messageHandler === drain) this.messageHandler = null;
        resolve();
      }, 1500);
      const drain = (line: string) => {
        if (line === 'readyok') {
          window.clearTimeout(timer);
          if (this.messageHandler === drain) this.messageHandler = null;
          resolve();
        }
      };
      this.messageHandler = drain;
      try {
        worker.postMessage('stop');
        worker.postMessage('isready');
      } catch {
        window.clearTimeout(timer);
        this.messageHandler = null;
        resolve();
      }
    });
  }

  async evaluateFen(
    fen: string,
    depth: number,
    options?: {
      moveTimeMs?: number;
      signal?: AbortSignal;
      onDepth?: (depth: number) => void;
    },
  ): Promise<EngineEvaluation> {
    await this.init();
    const worker = this.worker;
    if (!worker) {
      throw new Error('Stockfish worker is unavailable.');
    }

    if (options?.signal?.aborted) {
      throw new DOMException('Analysis aborted', 'AbortError');
    }

    await this.syncEngine();

    if (options?.signal?.aborted) {
      throw new DOMException('Analysis aborted', 'AbortError');
    }

    return new Promise<EngineEvaluation>((resolve, reject) => {
      let best: EngineEvaluation = {
        scoreCp: 0,
        pvUci: [],
        depth: 0,
      };
      let finished = false;

      const cleanup = () => {
        if (this.messageHandler === handleLine) {
          this.messageHandler = null;
        }
        window.clearTimeout(timeoutId);
        options?.signal?.removeEventListener('abort', onAbort);
      };

      const finish = (evalResult: EngineEvaluation) => {
        if (finished) return;
        finished = true;
        cleanup();
        resolve(evalResult);
      };

      const onAbort = () => {
        if (finished) return;
        finished = true;
        cleanup();
        try {
          worker.postMessage('stop');
        } catch {
          // ignore
        }
        reject(new DOMException('Analysis aborted', 'AbortError'));
      };

      const maxMs = Math.max(1200, options?.moveTimeMs ?? depth * 450);
      const timeoutId = window.setTimeout(() => {
        try {
          worker.postMessage('stop');
        } catch {
          // ignore
        }
        // Give Stockfish a short moment to emit bestmove after stop, then settle
        window.setTimeout(() => finish(best), 600);
      }, maxMs);

      const handleLine = (line: string) => {
        const parsed = parseInfoLine(line);
        if (parsed) {
          if (parsed.depth !== undefined && parsed.depth >= best.depth) {
            best = {
              scoreCp: parsed.scoreCp ?? best.scoreCp,
              mateIn: parsed.mateIn,
              bestMoveUci: parsed.bestMoveUci ?? best.bestMoveUci,
              pvUci: parsed.pvUci ?? best.pvUci,
              depth: parsed.depth,
            };
            options?.onDepth?.(parsed.depth);
          }
          return;
        }

        if (line.startsWith('bestmove')) {
          const parts = line.split(/\s+/);
          const bm = parts[1];
          if (bm && /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(bm)) {
            best.bestMoveUci = bm;
            if (best.pvUci.length === 0) {
              best.pvUci = [bm];
            }
          }
          finish(best);
        }
      };

      options?.signal?.addEventListener('abort', onAbort, { once: true });
      this.messageHandler = handleLine;
      worker.postMessage(`position fen ${fen}`);
      worker.postMessage(`go depth ${depth}`);
    });
  }

  terminate(): void {
    this.messageHandler = null;
    this.ready = false;
    this.initPromise = null;
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // ignore
      }
      this.worker = null;
    }
  }
}

let sharedRunner: StockfishRunner | null = null;

export function getSharedStockfish(): StockfishRunner {
  if (!sharedRunner) {
    sharedRunner = new StockfishRunner();
  }
  return sharedRunner;
}

export function resetSharedStockfish(): void {
  if (sharedRunner) {
    sharedRunner.terminate();
    sharedRunner = null;
  }
}
