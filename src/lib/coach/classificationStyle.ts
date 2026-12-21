import type { CoachClassification, MoveBadge } from '../chess/types';

/**
 * Single source of truth for how each Coach grade looks (Chess.com Game Review palette),
 * shared by the review panel, the talking-coach banner and the canvas board badges.
 */
export interface ClassificationStyle {
  label: string;
  /** Short glyph shown in tables/chips */
  symbol: string;
  /** Solid badge colour */
  color: string;
  /** Glyph colour on top of `color` */
  onColor: string;
  /** Very light tint for backgrounds */
  tint: string;
  /** Readable dark text colour for the grade name on a tinted background */
  ink: string;
  /** Which vector glyph to draw inside the badge circle */
  glyph: 'text' | 'star' | 'check' | 'book' | 'cross';
  /** Past-tense phrasing: "Nf3 is {phrase}" */
  phrase: string;
}

export const CLASSIFICATION_ORDER: CoachClassification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

export const CLASSIFICATION_STYLE: Record<CoachClassification, ClassificationStyle> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    color: '#1BACA6',
    onColor: '#FFFFFF',
    tint: '#E3F6F5',
    ink: '#0B5E5A',
    glyph: 'text',
    phrase: 'brilliant',
  },
  great: {
    label: 'Great',
    symbol: '!',
    color: '#5C8BB0',
    onColor: '#FFFFFF',
    tint: '#E8F0F7',
    ink: '#264B69',
    glyph: 'text',
    phrase: 'a great move',
  },
  best: {
    label: 'Best',
    symbol: '★',
    color: '#81B64C',
    onColor: '#FFFFFF',
    tint: '#EEF6E4',
    ink: '#3B5A1A',
    glyph: 'star',
    phrase: 'the best move',
  },
  excellent: {
    label: 'Excellent',
    symbol: '✓',
    color: '#96BC4B',
    onColor: '#FFFFFF',
    tint: '#F0F6E2',
    ink: '#44591A',
    glyph: 'check',
    phrase: 'excellent',
  },
  good: {
    label: 'Good',
    symbol: '✓',
    color: '#A3B787',
    onColor: '#FFFFFF',
    tint: '#F2F5EC',
    ink: '#4B5A33',
    glyph: 'check',
    phrase: 'good',
  },
  book: {
    label: 'Book',
    symbol: 'B',
    color: '#A88865',
    onColor: '#FFFFFF',
    tint: '#F6EFE7',
    ink: '#5E4630',
    glyph: 'book',
    phrase: 'a book move',
  },
  inaccuracy: {
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#F7C631',
    onColor: '#4A3A00',
    tint: '#FEF5D6',
    ink: '#6B5200',
    glyph: 'text',
    phrase: 'an inaccuracy',
  },
  mistake: {
    label: 'Mistake',
    symbol: '?',
    color: '#FFA459',
    onColor: '#FFFFFF',
    tint: '#FFEEDD',
    ink: '#7A3E08',
    glyph: 'text',
    phrase: 'a mistake',
  },
  miss: {
    label: 'Miss',
    symbol: '✕',
    color: '#FF7769',
    onColor: '#FFFFFF',
    tint: '#FFE9E6',
    ink: '#8A2418',
    glyph: 'cross',
    phrase: 'a miss',
  },
  blunder: {
    label: 'Blunder',
    symbol: '??',
    color: '#FA412D',
    onColor: '#FFFFFF',
    tint: '#FDE3DF',
    ink: '#8C1608',
    glyph: 'text',
    phrase: 'a blunder',
  },
};

/** Reverse lookup used by the canvas renderer, which only knows about MoveBadge. */
export const BADGE_TO_CLASSIFICATION: Record<MoveBadge, CoachClassification> = {
  '!!': 'brilliant',
  '!': 'great',
  '!?': 'great',
  '?!': 'inaccuracy',
  '?': 'mistake',
  '??': 'blunder',
  best: 'best',
  excellent: 'excellent',
  good: 'good',
  book: 'book',
  miss: 'miss',
};

export function badgeForClassification(cls: CoachClassification): MoveBadge {
  switch (cls) {
    case 'brilliant':
      return '!!';
    case 'great':
      return '!';
    case 'inaccuracy':
      return '?!';
    case 'mistake':
      return '?';
    case 'blunder':
      return '??';
    default:
      return cls;
  }
}
