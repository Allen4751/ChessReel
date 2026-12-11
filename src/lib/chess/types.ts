export type PieceColor = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type PieceKey = `${PieceColor}${Uppercase<PieceType>}`;

export type BoardTheme = 'classic' | 'brown' | 'blue' | 'dark' | 'walnut';
export type PieceSetId = 'cburnett' | 'neo' | 'alpha' | 'merida';
export type BackgroundStyle = 'gradient' | 'wood' | 'felt' | 'solid';
export type AspectRatio = '9:16' | '16:9';
export type PlaybackSpeed = 0.25 | 0.5 | 0.75 | 1 | 1.5 | 2;
export type BoardOrientation = 'white' | 'black';

export type MoveBadge = '!!' | '!' | '!?' | '?!' | '?' | '??';

export interface BoardArrow {
  from: string; // e.g. 'f3'
  to: string; // e.g. 'h7'
  color: 'green' | 'red' | 'amber' | 'blue';
}

export interface BoardSquareMark {
  square: string;
  color: 'green' | 'red' | 'amber' | 'blue';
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
  narrationText: string;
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
}

export interface ReelSettings {
  theme: BoardTheme;
  pieceSet: PieceSetId;
  backgroundStyle: BackgroundStyle;
  customBgColor: string;
  aspectRatio: AspectRatio;
  speed: PlaybackSpeed;
  orientation: BoardOrientation;
  showIntroCard: boolean;
  showOutroCard: boolean;
  soundEnabled: boolean;
  highlightMode: boolean; // Auto-detected exciting moments reel
  // Clip trimming (1-based ply indices)
  clipStartPly: number;
  clipEndPly: number;
  // Overlays
  hookText: string;
  showOpening: boolean;
  showEvalBar: boolean;
  showClocks: boolean;
  showCapturedMaterial: boolean;
  showMoveBadges: boolean;
  // Voice-over narration
  voiceOverEnabled: boolean;
  voiceMode: 'browser' | 'studio';
  voiceName: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  // Branding & card fields
  watermarkText: string;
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
