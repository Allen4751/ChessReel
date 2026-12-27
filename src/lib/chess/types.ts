export type PieceColor = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type PieceKey = `${PieceColor}${Uppercase<PieceType>}`;

export type BoardTheme = 'classic' | 'brown' | 'blue' | 'dark' | 'walnut';
export type PieceSetId = 'cburnett' | 'neo' | 'alpha' | 'merida';
export type BackgroundStyle = 'gradient' | 'wood' | 'felt' | 'solid';
export type AspectRatio = '9:16' | '16:9';
export type ExportQuality = '720p' | '1080p';
export type PlaybackSpeed = 0.05 | 0.1 | 0.15 | 0.2 | 0.25 | 0.5 | 0.75 | 1 | 1.5 | 2;
export type BoardOrientation = 'white' | 'black';

export type MusicTrackId = 'none' | 'lofi' | 'tension' | 'cinematic' | 'custom';
export type SoundPackId = 'chesscom-audio' | 'studio-wood';
export type DramaticHoldLevel = 'off' | 'balanced' | 'dramatic';
export type ClockPreset = 'pgn' | 'bullet-1' | 'blitz-3' | 'blitz-5' | 'rapid-10';
export type AnnotationColor = 'green' | 'red' | 'amber' | 'blue';

export type MoveBadge =
  | '!!'
  | '!'
  | '!?'
  | '?!'
  | '?'
  | '??'
  // Chess.com-style review icons (set by the Coach, drawn as vector glyphs)
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'miss';

export interface BoardArrow {
  from: string; // e.g. 'f3'
  to: string; // e.g. 'h7'
  color: AnnotationColor;
}

export interface BoardSquareMark {
  square: string;
  color: AnnotationColor;
}

export interface MaterialState {
  capturedByWhite: PieceType[]; // Black pieces captured by White
  capturedByBlack: PieceType[]; // White pieces captured by Black
  advantageWhite: number; // > 0 means White ahead in material, < 0 means Black ahead
}

export interface BoardCell {
  color: PieceColor;
  type: PieceType;
  key: PieceKey;
}

export type BoardGrid = (BoardCell | null)[][]; // [rank 0..7 (8 down to 1)][file 0..7 (a to h)]

export interface ParsedMove {
  ply: number; // 1-based ply index
  moveNumber: number; // 1-based full move number
  color: PieceColor;
  san: string;
  from: string;
  to: string;
  fromCoord: { row: number; col: number };
  toCoord: { row: number; col: number };
  piece: PieceType;
  captured?: PieceType;
  promotion?: PieceType;
  isCastle: boolean;
  /** Chess960 only: where the rook starts and ends when castling. */
  castleRook?: { from: string; to: string };
  isEnPassant: boolean;
  isCapture: boolean;
  isCheck: boolean;
  isCheckmate: boolean;
  fenBefore: string;
  fenAfter: string;
  boardBefore: BoardGrid;
  boardAfter: BoardGrid;
  checkedKingCoord: { row: number; col: number } | null;
  excitingReason: string | null;
  isExciting: boolean;
  // Enhanced metadata
  evalBeforeCp: number; // White-perspective centipawns (-10000..10000)
  evalAfterCp: number;
  mateIn?: number; // +N white mates in N, -N black mates in N
  materialAfter: MaterialState;
  whiteClock?: string;
  blackClock?: string;
  comment?: string;
  badge?: MoveBadge;
  arrows: BoardArrow[];
  squareMarks: BoardSquareMark[];
}

export interface GameMetadata {
  white: string;
  black: string;
  whiteElo?: string;
  blackElo?: string;
  event?: string;
  date?: string;
  result: string;
  termination?: string;
  opening?: string;
  eco?: string;
  hasClocks: boolean;
}

export interface ParsedGame {
  pgn: string;
  metadata: GameMetadata;
  initialFen: string;
  initialBoard: BoardGrid;
  initialMaterial: MaterialState;
  initialEvalCp: number;
  moves: ParsedMove[];
  excitingMovePlies: number[];
}

export interface MoveOverride {
  badge?: MoveBadge | null;
  comment?: string;
  arrows?: BoardArrow[];
  squareMarks?: BoardSquareMark[];
}

export type CoachClassification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export interface CoachPhaseSummary {
  phase: GamePhase;
  startPly: number;
  endPly: number;
  /** Accuracy 0..100 for each side within this phase, or null if that side made no move in it */
  white: number | null;
  black: number | null;
}

export interface CoachMoveAnalysis {
  ply: number;
  classification: CoachClassification;
  badge?: MoveBadge;
  evalBeforeCp: number;
  evalAfterCp: number;
  mateBefore?: number;
  mateAfter?: number;
  winChanceBefore: number; // 0..100 for mover
  winChanceAfter: number; // 0..100 for mover
  winChanceLoss: number; // >= 0
  playedSan: string;
  playedUci: string;
  bestMoveUci?: string;
  bestMoveSan?: string;
  bestLineSan: string[];
  refutationLineSan: string[];
  headline: string;
  explanation: string;
  shortCaption: string; // concise caption suitable for exported video frames
  /** What the move ignored or exposed (flagged moves only) */
  missedThreat?: string;
  /** Why the engine's move was better (flagged moves only) */
  whyBetter?: string;
  coachArrows: BoardArrow[];
  isKeyMoment: boolean;
}

export interface CoachSideSummary {
  accuracy: number; // 0..100
  avgWinLoss: number;
  estimatedElo: number;
  counts: Record<CoachClassification, number>;
}

export interface CoachGameReport {
  engineName: string;
  depth: number;
  analyzedAt: string;
  white: CoachSideSummary;
  black: CoachSideSummary;
  moves: Record<number, CoachMoveAnalysis>; // keyed by 1-based ply
  keyMomentPlies: number[];
  /** Opening / middlegame / endgame accuracy breakdown (only phases that occurred) */
  phases?: CoachPhaseSummary[];
  /** True when Stockfish could not start and a crude material-only evaluation was used instead */
  isFallback?: boolean;
}

export interface ReelSettings {
  theme: BoardTheme;
  pieceSet: PieceSetId;
  backgroundStyle: BackgroundStyle;
  customBgColor: string;
  aspectRatio: AspectRatio;
  exportQuality: ExportQuality;
  speed: PlaybackSpeed;
  orientation: BoardOrientation;
  showIntroCard: boolean;
  showOutroCard: boolean;
  soundEnabled: boolean;
  soundPack: SoundPackId;
  sfxVolume: number; // 0..1
  musicTrack: MusicTrackId;
  musicVolume: number; // 0..1
  customMusicName?: string;
  dramaticHold: DramaticHoldLevel;
  highlightMode: boolean; // Auto-detected exciting moments reel
  // Clip trimming (1-based ply indices)
  clipStartPly: number;
  clipEndPly: number;
  // Overlays & HUD
  hookText: string;
  showOpening: boolean;
  showEvalBar: boolean;
  showClocks: boolean;
  clockPreset: ClockPreset;
  showCapturedMaterial: boolean;
  showMoveBadges: boolean;
  showCoordinates: boolean;
  showCheckmateBanner: boolean;
  // Branding & card fields
  watermarkText: string;
  watermarkLogoDataUrl?: string;
  whiteDisplayName: string;
  blackDisplayName: string;
  resultDisplay: string;
  dateDisplay: string;
}

export interface SavedReelProject {
  id: string;
  title: string;
  pgn: string;
  settings: ReelSettings;
  moveOverrides?: Record<number, MoveOverride>;
  savedAt: string;
  moveCount: number;
}

export interface CachedVideoEntry {
  id: string;
  title: string;
  filename: string;
  blob: Blob;
  aspectRatio: AspectRatio;
  quality: ExportQuality;
  speed: PlaybackSpeed;
  durationSec: number;
  byteSize: number;
  createdAt: string;
}
