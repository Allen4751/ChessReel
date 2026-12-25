import { cpToEvalRatio, formatEvalLabel } from '../chess/eval';
import { squareToCoord } from '../chess/parser';
import type {
  BoardArrow,
  BoardGrid,
  MaterialState,
  MoveBadge,
  ParsedGame,
  ParsedMove,
  PieceKey,
  PieceType,
  ReelSettings,
} from '../chess/types';
import { BADGE_TO_CLASSIFICATION, CLASSIFICATION_STYLE } from '../coach/classificationStyle';
import { easeInOutCubic, type FrameState, type Timeline } from './animator';
import type { PieceImageMap } from './pieces';

interface ThemePalette {
  bgTop: string;
  bgBottom: string;
  cardBg: string;
  cardBorder: string;
  lightSquare: string;
  darkSquare: string;
  coordOnLight: string;
  coordOnDark: string;
  highlightFrom: string;
  highlightTo: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  progressTrack: string;
}

const PALETTES: Record<ReelSettings['theme'], ThemePalette> = {
  brown: {
    bgTop: '#261B15',
    bgBottom: '#160F0C',
    cardBg: 'rgba(255, 248, 240, 0.08)',
    cardBorder: 'rgba(255, 248, 240, 0.16)',
    lightSquare: '#F0D9B5',
    darkSquare: '#B58863',
    coordOnLight: '#B58863',
    coordOnDark: '#F0D9B5',
    highlightFrom: 'rgba(246, 214, 105, 0.48)',
    highlightTo: 'rgba(246, 214, 105, 0.68)',
    textPrimary: '#FAF6F0',
    textSecondary: '#C8B8A6',
    accent: '#EAB308',
    progressTrack: 'rgba(255, 248, 240, 0.14)',
  },
  classic: {
    bgTop: '#16241B',
    bgBottom: '#0E1712',
    cardBg: 'rgba(255, 255, 255, 0.08)',
    cardBorder: 'rgba(255, 255, 255, 0.15)',
    lightSquare: '#EEEED2',
    darkSquare: '#769656',
    coordOnLight: '#769656',
    coordOnDark: '#EEEED2',
    highlightFrom: 'rgba(246, 246, 105, 0.55)',
    highlightTo: 'rgba(246, 246, 105, 0.72)',
    textPrimary: '#F8FAFC',
    textSecondary: '#A7B8AD',
    accent: '#4ADE80',
    progressTrack: 'rgba(255, 255, 255, 0.14)',
  },
  blue: {
    bgTop: '#131F2E',
    bgBottom: '#0B131D',
    cardBg: 'rgba(255, 255, 255, 0.07)',
    cardBorder: 'rgba(255, 255, 255, 0.14)',
    lightSquare: '#EAE9D2',
    darkSquare: '#4B7399',
    coordOnLight: '#4B7399',
    coordOnDark: '#EAE9D2',
    highlightFrom: 'rgba(125, 211, 252, 0.46)',
    highlightTo: 'rgba(125, 211, 252, 0.65)',
    textPrimary: '#F8FAFC',
    textSecondary: '#A5B8CC',
    accent: '#60A5FA',
    progressTrack: 'rgba(255, 255, 255, 0.14)',
  },
  walnut: {
    bgTop: '#241812',
    bgBottom: '#140C08',
    cardBg: 'rgba(255, 245, 230, 0.08)',
    cardBorder: 'rgba(255, 230, 190, 0.18)',
    lightSquare: '#E7CEA8',
    darkSquare: '#8B5A2B',
    coordOnLight: '#8B5A2B',
    coordOnDark: '#E7CEA8',
    highlightFrom: 'rgba(251, 191, 36, 0.44)',
    highlightTo: 'rgba(251, 191, 36, 0.62)',
    textPrimary: '#FDF8F0',
    textSecondary: '#D6BFA6',
    accent: '#F59E0B',
    progressTrack: 'rgba(255, 245, 230, 0.14)',
  },
  dark: {
    bgTop: '#12151C',
    bgBottom: '#090B0F',
    cardBg: 'rgba(255, 255, 255, 0.05)',
    cardBorder: 'rgba(255, 255, 255, 0.12)',
    lightSquare: '#A6B0BE',
    darkSquare: '#3B4554',
    coordOnLight: '#3B4554',
    coordOnDark: '#CBD5E1',
    highlightFrom: 'rgba(56, 189, 248, 0.36)',
    highlightTo: 'rgba(56, 189, 248, 0.52)',
    textPrimary: '#F1F5F9',
    textSecondary: '#94A3B8',
    accent: '#38BDF8',
    progressTrack: 'rgba(255, 255, 255, 0.12)',
  },
};

const ARROW_COLORS: Record<BoardArrow['color'], string> = {
  green: 'rgba(34, 197, 94, 0.82)',
  red: 'rgba(239, 68, 68, 0.82)',
  amber: 'rgba(245, 158, 11, 0.84)',
  blue: 'rgba(59, 130, 246, 0.82)',
};

const CAPTURE_GLYPHS: Record<PieceType, string> = {
  q: '♛',
  r: '♜',
  b: '♝',
  n: '♞',
  p: '♟',
  k: '',
};

export function getCanvasResolution(
  aspectRatio: ReelSettings['aspectRatio'],
  exportQuality: ReelSettings['exportQuality'] = '1080p',
): {
  width: number;
  height: number;
} {
  if (exportQuality === '720p') {
    return aspectRatio === '9:16'
      ? { width: 720, height: 1280 }
      : { width: 1280, height: 720 };
  }
  return aspectRatio === '9:16'
    ? { width: 1080, height: 1920 }
    : { width: 1920, height: 1080 };
}

export interface BoardGeometry {
  isVertical: boolean;
  evalBarGap: number;
  evalBarW: number;
  boardSize: number;
  totalUnitW: number;
  evalBarX: number;
  boardX: number;
  boardY: number;
  sqSize: number;
}

export function getBoardLayout(
  width: number,
  height: number,
  showEvalBar: boolean,
): BoardGeometry {
  const isVertical = height > width;
  const evalBarGap = showEvalBar ? (isVertical ? 8 : 16) : 0;
  const evalBarW = showEvalBar ? (isVertical ? 18 : 30) : 0;
  const boardSize = isVertical ? (showEvalBar ? 1044 : 1068) : 876;
  const totalUnitW = evalBarW + evalBarGap + boardSize;
  const evalBarX = isVertical ? Math.round((width - totalUnitW) / 2) : 68;
  const boardX = evalBarX + evalBarW + evalBarGap;
  const boardY = Math.round((height - boardSize) / 2);
  const sqSize = boardSize / 8;

  return {
    isVertical,
    evalBarGap,
    evalBarW,
    boardSize,
    totalUnitW,
    evalBarX,
    boardX,
    boardY,
    sqSize,
  };
}

export function loadWatermarkLogo(dataUrl?: string): Promise<HTMLImageElement | null> {
  if (!dataUrl || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function mapCoord(
  row: number,
  col: number,
  flipped: boolean,
): { visualRow: number; visualCol: number } {
  return flipped
    ? { visualRow: 7 - row, visualCol: 7 - col }
    : { visualRow: row, visualCol: col };
}

function getCastlingRookMove(move: ParsedMove): {
  from: { row: number; col: number };
  to: { row: number; col: number };
  key: PieceKey;
} | null {
  if (!move.isCastle) return null;
  if (move.castleRook) {
    return {
      from: squareToCoord(move.castleRook.from),
      to: squareToCoord(move.castleRook.to),
      key: `${move.color}R` as PieceKey,
    };
  }
  const rank = move.color === 'w' ? '1' : '8';
  const key = `${move.color}R` as PieceKey;
  if (move.to === `g${rank}`) {
    return { from: squareToCoord(`h${rank}`), to: squareToCoord(`f${rank}`), key };
  }
  if (move.to === `c${rank}`) {
    return { from: squareToCoord(`a${rank}`), to: squareToCoord(`d${rank}`), key };
  }
  return null;
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: ThemePalette,
  settings: ReelSettings,
) {
  if (settings.backgroundStyle === 'solid') {
    ctx.fillStyle = settings.customBgColor || palette.bgBottom;
    ctx.fillRect(0, 0, width, height);
    return;
  }

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, palette.bgTop);
  grad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  if (settings.backgroundStyle === 'wood') {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 225, 190, 0.035)';
    ctx.lineWidth = 2;
    for (let y = 14; y < height; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(
        width * 0.3,
        y + Math.sin(y * 0.02) * 8,
        width * 0.7,
        y - Math.cos(y * 0.015) * 8,
        width,
        y + 3,
      );
      ctx.stroke();
    }
    ctx.restore();
  } else if (settings.backgroundStyle === 'felt') {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.022)';
    const step = 18;
    for (let y = 0; y < height; y += step) {
      for (let x = (y % (step * 2) === 0 ? 0 : step / 2); x < width; x += step) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
    ctx.restore();
  }
}

function drawEvalBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  evalCp: number,
  mateIn: number | undefined,
  flipped: boolean,
) {
  const ratio = cpToEvalRatio(evalCp, mateIn);
  const whiteHeight = Math.round(h * ratio);

  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 8);
  ctx.clip();

  if (!flipped) {
    // Black at top, White at bottom
    ctx.fillStyle = '#262522';
    ctx.fillRect(x, y, w, h - whiteHeight);
    ctx.fillStyle = '#F5F4F0';
    ctx.fillRect(x, y + (h - whiteHeight), w, whiteHeight);
  } else {
    // White at top, Black at bottom
    ctx.fillStyle = '#F5F4F0';
    ctx.fillRect(x, y, w, whiteHeight);
    ctx.fillStyle = '#262522';
    ctx.fillRect(x, y + whiteHeight, w, h - whiteHeight);
  }

  // Score text inside stronger side
  const label = formatEvalLabel(evalCp, mateIn);
  ctx.font = `700 ${Math.max(12, Math.round(w * 0.42))}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  const whiteWinning = evalCp >= 0 || (mateIn !== undefined && mateIn > 0);
  if (whiteWinning) {
    ctx.fillStyle = '#18181B';
    ctx.textBaseline = flipped ? 'top' : 'bottom';
    ctx.fillText(label, x + w / 2, flipped ? y + 8 : y + h - 8);
  } else {
    ctx.fillStyle = '#F8FAFC';
    ctx.textBaseline = flipped ? 'bottom' : 'top';
    ctx.fillText(label, x + w / 2, flipped ? y + h - 8 : y + 8);
  }

  ctx.restore();
}

function drawPlayerBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  name: string,
  elo: string | undefined,
  color: 'w' | 'b',
  isTurn: boolean,
  clockText: string | undefined,
  showClock: boolean,
  capturedPieces: PieceType[],
  materialAdvantage: number,
  showMaterial: boolean,
  palette: ThemePalette,
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = isTurn ? 2.5 : 1.5;
  ctx.strokeStyle = isTurn ? palette.accent : palette.cardBorder;
  ctx.stroke();

  // Piece color square
  const boxSize = Math.round(h * 0.56);
  const boxX = x + Math.round(h * 0.2);
  const boxY = y + Math.round((h - boxSize) / 2);
  drawRoundedRect(ctx, boxX, boxY, boxSize, boxSize, 10);
  ctx.fillStyle = color === 'w' ? '#F8FAFC' : '#18181B';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = color === 'w' ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.25)';
  ctx.stroke();

  const textX = boxX + boxSize + 18;
  const clockBoxW = showClock && clockText ? Math.round(h * 1.55) : 0;
  const rightReserve = clockBoxW + (elo ? 95 : 28);
  const maxNameW = Math.max(120, w - (textX - x) - rightReserve);

  const hasSubLine = showMaterial && (capturedPieces.length > 0 || materialAdvantage > 0);
  const nameY = hasSubLine ? y + h * 0.36 : y + h * 0.5;

  ctx.fillStyle = palette.textPrimary;
  ctx.font = `700 ${Math.round(h * 0.32)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  let displayName = name || (color === 'w' ? 'White' : 'Black');
  while (ctx.measureText(displayName).width > maxNameW && displayName.length > 3) {
    displayName = `${displayName.slice(0, -2)}…`;
  }
  ctx.fillText(displayName, textX, nameY);

  if (elo) {
    const nameWidth = ctx.measureText(displayName).width;
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `600 ${Math.round(h * 0.23)}px "JetBrains Mono", monospace`;
    ctx.fillText(`(${elo})`, textX + nameWidth + 10, nameY);
  }

  // Captured pieces + material advantage sub-line
  if (hasSubLine) {
    const glyphs = capturedPieces
      .slice(0, 12)
      .map((p) => CAPTURE_GLYPHS[p])
      .join('');
    const advStr = materialAdvantage > 0 ? ` +${materialAdvantage}` : '';
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `600 ${Math.round(h * 0.24)}px "DM Sans", system-ui, sans-serif`;
    ctx.fillText(`${glyphs}${advStr}`, textX, y + h * 0.72);
  }

  // Live Clock Box on right
  if (showClock && clockText) {
    const cw = clockBoxW;
    const ch = Math.round(h * 0.64);
    const cx = x + w - cw - Math.round(h * 0.18);
    const cy = y + Math.round((h - ch) / 2);

    drawRoundedRect(ctx, cx, cy, cw, ch, 10);
    ctx.fillStyle = isTurn
      ? color === 'w'
        ? '#F8FAFC'
        : '#1E293B'
      : 'rgba(0, 0, 0, 0.32)';
    ctx.fill();
    if (isTurn) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = palette.accent;
      ctx.stroke();
    }

    ctx.fillStyle = isTurn && color === 'w' ? '#111827' : '#F8FAFC';
    ctx.font = `700 ${Math.round(ch * 0.5)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(clockText, cx + cw / 2, cy + ch / 2);
  }

  ctx.restore();
}

function drawBoardArrow(
  ctx: CanvasRenderingContext2D,
  arrow: BoardArrow,
  boardX: number,
  boardY: number,
  sqSize: number,
  flipped: boolean,
) {
  const fromC = squareToCoord(arrow.from);
  const toC = squareToCoord(arrow.to);
  const f = mapCoord(fromC.row, fromC.col, flipped);
  const t = mapCoord(toC.row, toC.col, flipped);

  const x1 = boardX + (f.visualCol + 0.5) * sqSize;
  const y1 = boardY + (f.visualRow + 0.5) * sqSize;
  const x2 = boardX + (t.visualCol + 0.5) * sqSize;
  const y2 = boardY + (t.visualRow + 0.5) * sqSize;

  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = sqSize * 0.34;
  const lineWidth = sqSize * 0.16;
  const endX = x2 - Math.cos(angle) * (headLen * 0.68);
  const endY = y2 - Math.sin(angle) * (headLen * 0.68);

  ctx.save();
  ctx.strokeStyle = ARROW_COLORS[arrow.color] ?? ARROW_COLORS.green;
  ctx.fillStyle = ARROW_COLORS[arrow.color] ?? ARROW_COLORS.green;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(endX, endY);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLen * Math.cos(angle - Math.PI / 6),
    y2 - headLen * Math.sin(angle - Math.PI / 6),
  );
  ctx.lineTo(
    x2 - headLen * Math.cos(angle + Math.PI / 6),
    y2 - headLen * Math.sin(angle + Math.PI / 6),
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawMoveBadge(
  ctx: CanvasRenderingContext2D,
  badge: MoveBadge,
  sx: number,
  sy: number,
  sqSize: number,
) {
  const style = CLASSIFICATION_STYLE[BADGE_TO_CLASSIFICATION[badge]];
  const r = Math.max(13, sqSize * 0.19);
  const cx = sx + sqSize - r * 0.72;
  const cy = sy + r * 0.72;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = style.color;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  ctx.fillStyle = style.onColor;
  ctx.strokeStyle = style.onColor;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (style.glyph) {
    case 'star': {
      // 5-point star
      const outer = r * 0.62;
      const inner = outer * 0.42;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? outer : inner;
        const ang = -Math.PI / 2 + (i * Math.PI) / 5;
        const px = cx + Math.cos(ang) * rad;
        const py = cy + 0.04 * r + Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'check': {
      ctx.lineWidth = Math.max(2.5, r * 0.2);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.42, cy + r * 0.02);
      ctx.lineTo(cx - r * 0.1, cy + r * 0.34);
      ctx.lineTo(cx + r * 0.46, cy - r * 0.3);
      ctx.stroke();
      break;
    }
    case 'cross': {
      ctx.lineWidth = Math.max(2.5, r * 0.22);
      const d = r * 0.36;
      ctx.beginPath();
      ctx.moveTo(cx - d, cy - d);
      ctx.lineTo(cx + d, cy + d);
      ctx.moveTo(cx + d, cy - d);
      ctx.lineTo(cx - d, cy + d);
      ctx.stroke();
      break;
    }
    case 'book': {
      // Open book: two pages meeting at the spine
      const w = r * 0.5;
      const h = r * 0.42;
      ctx.lineWidth = Math.max(2, r * 0.14);
      ctx.beginPath();
      ctx.moveTo(cx, cy - h * 0.7);
      ctx.lineTo(cx, cy + h);
      ctx.moveTo(cx, cy - h * 0.7);
      ctx.quadraticCurveTo(cx - w * 0.55, cy - h * 1.05, cx - w, cy - h * 0.7);
      ctx.lineTo(cx - w, cy + h * 0.75);
      ctx.quadraticCurveTo(cx - w * 0.55, cy + h * 0.4, cx, cy + h);
      ctx.moveTo(cx, cy - h * 0.7);
      ctx.quadraticCurveTo(cx + w * 0.55, cy - h * 1.05, cx + w, cy - h * 0.7);
      ctx.lineTo(cx + w, cy + h * 0.75);
      ctx.quadraticCurveTo(cx + w * 0.55, cy + h * 0.4, cx, cy + h);
      ctx.stroke();
      break;
    }
    default: {
      ctx.font = `800 ${Math.round(r * 1.05)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(style.symbol, cx, cy + 1);
    }
  }
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

/**
 * Deterministically renders one full video frame onto `ctx` for any `frameState`.
 */
export function renderFrame(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  game: ParsedGame,
  timeline: Timeline,
  frameState: FrameState,
  settings: ReelSettings,
  pieces: PieceImageMap | null,
  logoImage?: HTMLImageElement | null,
) {
  const width = canvasHeight > canvasWidth ? 1080 : 1920;
  const height = canvasHeight > canvasWidth ? 1920 : 1080;

  ctx.save();
  if (canvasWidth !== width || canvasHeight !== height) {
    ctx.scale(canvasWidth / width, canvasHeight / height);
  }

  const palette = PALETTES[settings.theme] ?? PALETTES.brown;
  const flipped = settings.orientation === 'black';

  // 1. Background
  drawBackground(ctx, width, height, palette, settings);

  // Determine board + optional eval bar geometry
  const {
    isVertical,
    boardSize,
    totalUnitW,
    evalBarX,
    boardX,
    boardY,
    sqSize,
  } = getBoardLayout(width, height, settings.showEvalBar);
  const evalBarW = settings.showEvalBar ? (isVertical ? 18 : 30) : 0;

  // Resolve current board state, material, clocks, and eval
  const activeMove = frameState.activeMove;
  const animT = easeInOutCubic(frameState.moveAnimProgress);
  const isAnimatingMove = activeMove !== null && frameState.moveAnimProgress < 1;

  let baseGrid: BoardGrid;
  let currentMaterial: MaterialState;
  let currentEvalCp: number;
  let currentMateIn: number | undefined;

  if (!activeMove) {
    baseGrid = timeline.initialClipBoard;
    currentMaterial = timeline.initialClipMaterial;
    currentEvalCp = timeline.initialClipEvalCp;
  } else if (isAnimatingMove) {
    baseGrid = activeMove.boardBefore;
    currentMaterial = activeMove.materialAfter;
    currentEvalCp =
      activeMove.evalBeforeCp + (activeMove.evalAfterCp - activeMove.evalBeforeCp) * animT;
    currentMateIn = activeMove.mateIn;
  } else {
    baseGrid = activeMove.boardAfter;
    currentMaterial = activeMove.materialAfter;
    currentEvalCp = activeMove.evalAfterCp;
    currentMateIn = activeMove.mateIn;
  }

  // 2. Eval Bar (if enabled)
  if (settings.showEvalBar) {
    drawEvalBar(
      ctx,
      evalBarX,
      boardY,
      evalBarW,
      boardSize,
      currentEvalCp,
      currentMateIn,
      flipped,
    );
  }

  // 3. Board outer bezel
  ctx.save();
  drawRoundedRect(ctx, boardX - 10, boardY - 10, boardSize + 20, boardSize + 20, 18);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, boardX, boardY, boardSize, boardSize, 12);
  ctx.clip();

  // 4. Draw 64 squares + highlights + coordinates
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const { visualRow, visualCol } = mapCoord(r, c, flipped);
      const sx = boardX + visualCol * sqSize;
      const sy = boardY + visualRow * sqSize;
      const isLight = (r + c) % 2 === 0;

      ctx.fillStyle = isLight ? palette.lightSquare : palette.darkSquare;
      ctx.fillRect(sx, sy, sqSize + 0.5, sqSize + 0.5);

      if (activeMove) {
        const isFrom = activeMove.fromCoord.row === r && activeMove.fromCoord.col === c;
        const isTo = activeMove.toCoord.row === r && activeMove.toCoord.col === c;
        if (isFrom) {
          ctx.fillStyle = palette.highlightFrom;
          ctx.fillRect(sx, sy, sqSize + 0.5, sqSize + 0.5);
        } else if (isTo) {
          ctx.fillStyle = palette.highlightTo;
          ctx.fillRect(sx, sy, sqSize + 0.5, sqSize + 0.5);
        }

        // Custom square marks ([%csl ...])
        for (const mark of activeMove.squareMarks) {
          const mc = squareToCoord(mark.square);
          if (mc.row === r && mc.col === c) {
            ctx.fillStyle = ARROW_COLORS[mark.color].replace(/0\.\d+\)/, '0.45)');
            ctx.fillRect(sx, sy, sqSize + 0.5, sqSize + 0.5);
          }
        }
      }

      if (activeMove && !isAnimatingMove && activeMove.checkedKingCoord) {
        if (activeMove.checkedKingCoord.row === r && activeMove.checkedKingCoord.col === c) {
          const cx = sx + sqSize / 2;
          const cy = sy + sqSize / 2;
          const rg = ctx.createRadialGradient(cx, cy, sqSize * 0.08, cx, cy, sqSize * 0.55);
          rg.addColorStop(
            0,
            activeMove.isCheckmate ? 'rgba(220, 38, 38, 0.95)' : 'rgba(239, 68, 68, 0.82)',
          );
          rg.addColorStop(1, 'rgba(220, 38, 38, 0)');
          ctx.fillStyle = rg;
          ctx.fillRect(sx, sy, sqSize, sqSize);
        }
      }

      if (
        activeMove &&
        !isAnimatingMove &&
        activeMove.isCapture &&
        frameState.justLandedProgress < 0.7 &&
        activeMove.toCoord.row === r &&
        activeMove.toCoord.col === c
      ) {
        const p = frameState.justLandedProgress / 0.7;
        ctx.save();
        ctx.beginPath();
        ctx.arc(
          sx + sqSize / 2,
          sy + sqSize / 2,
          sqSize * (0.24 + p * 0.28),
          0,
          Math.PI * 2,
        );
        ctx.lineWidth = Math.max(2, 6 * (1 - p));
        ctx.strokeStyle = `rgba(245, 158, 11, ${(1 - p) * 0.85})`;
        ctx.stroke();
        ctx.restore();
      }

      if (settings.showCoordinates) {
        const coordFontSize = Math.round(sqSize * 0.17);
        ctx.font = `700 ${coordFontSize}px "JetBrains Mono", monospace`;
        if (visualCol === 0) {
          ctx.fillStyle = isLight ? palette.coordOnLight : palette.coordOnDark;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(String(8 - r), sx + 6, sy + 5);
        }
        if (visualRow === 7) {
          ctx.fillStyle = isLight ? palette.coordOnLight : palette.coordOnDark;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.fillText(String.fromCharCode(97 + c), sx + sqSize - 6, sy + sqSize - 4);
        }
      }
    }
  }

  // 5. Stationary pieces
  const rookCastle = isAnimatingMove && activeMove ? getCastlingRookMove(activeMove) : null;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = baseGrid[r][c];
      if (!cell) continue;

      if (isAnimatingMove && activeMove) {
        if (activeMove.fromCoord.row === r && activeMove.fromCoord.col === c) continue;
        if (rookCastle && rookCastle.from.row === r && rookCastle.from.col === c) continue;
      }

      const { visualRow, visualCol } = mapCoord(r, c, flipped);
      const px = boardX + visualCol * sqSize;
      const py = boardY + visualRow * sqSize;

      let alpha = 1;
      if (
        isAnimatingMove &&
        activeMove &&
        activeMove.toCoord.row === r &&
        activeMove.toCoord.col === c
      ) {
        alpha = Math.max(0, 1 - animT * 2.4);
      }

      if (pieces && pieces[cell.key]) {
        ctx.save();
        ctx.globalAlpha = alpha;
        const pad = sqSize * 0.06;
        ctx.drawImage(pieces[cell.key], px + pad, py + pad, sqSize - pad * 2, sqSize - pad * 2);
        ctx.restore();
      }
    }
  }

  // 6. Tactical arrows
  if (activeMove && activeMove.arrows.length > 0) {
    for (const arrow of activeMove.arrows) {
      drawBoardArrow(ctx, arrow, boardX, boardY, sqSize, flipped);
    }
  }

  // 7. Moving piece(s) with snappy lift arc
  if (isAnimatingMove && activeMove) {
    if (rookCastle && pieces?.[rookCastle.key]) {
      const rf = mapCoord(rookCastle.from.row, rookCastle.from.col, flipped);
      const rt = mapCoord(rookCastle.to.row, rookCastle.to.col, flipped);
      const rx = boardX + (rf.visualCol + (rt.visualCol - rf.visualCol) * animT) * sqSize;
      const ry = boardY + (rf.visualRow + (rt.visualRow - rf.visualRow) * animT) * sqSize;
      const pad = sqSize * 0.06;
      ctx.drawImage(pieces[rookCastle.key], rx + pad, ry + pad, sqSize - pad * 2, sqSize - pad * 2);
    }

    const fromV = mapCoord(activeMove.fromCoord.row, activeMove.fromCoord.col, flipped);
    const toV = mapCoord(activeMove.toCoord.row, activeMove.toCoord.col, flipped);
    const curCol = fromV.visualCol + (toV.visualCol - fromV.visualCol) * animT;
    const curRow = fromV.visualRow + (toV.visualRow - fromV.visualRow) * animT;
    const arcLift = Math.sin(animT * Math.PI);
    const liftScale = 1 + arcLift * 0.04;
    const arcOffsetY = -arcLift * sqSize * 0.03;

    const movingKey = `${activeMove.color}${activeMove.piece.toUpperCase()}` as PieceKey;
    const img = pieces?.[movingKey];
    if (img) {
      const cx = boardX + (curCol + 0.5) * sqSize;
      const cy = boardY + (curRow + 0.5) * sqSize + arcOffsetY;
      const drawSize = sqSize * 0.88 * liftScale;
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
      ctx.shadowBlur = 7 * arcLift;
      ctx.shadowOffsetY = 4 * arcLift;
      ctx.drawImage(img, cx - drawSize / 2, cy - drawSize / 2, drawSize, drawSize);
      ctx.restore();
    }
  }

  // 8. Move Badge (!!, !, ?, ??) on destination square
  if (settings.showMoveBadges && activeMove && !isAnimatingMove && activeMove.badge) {
    const destV = mapCoord(activeMove.toCoord.row, activeMove.toCoord.col, flipped);
    const sx = boardX + destV.visualCol * sqSize;
    const sy = boardY + destV.visualRow * sqSize;
    drawMoveBadge(ctx, activeMove.badge, sx, sy, sqSize);
  }

  // 8b. Checkmate Victory Banner on board
  if (settings.showCheckmateBanner && activeMove?.isCheckmate && !isAnimatingMove) {
    const enter = Math.min(1, frameState.justLandedProgress / 0.28);
    const alpha = easeInOutCubic(enter);
    const winnerName =
      activeMove.color === 'w'
        ? settings.whiteDisplayName || 'White'
        : settings.blackDisplayName || 'Black';
    const bannerW = Math.round(boardSize * 0.72);
    const bannerH = Math.round(sqSize * 0.88);
    const bannerX = boardX + Math.round((boardSize - bannerW) / 2);
    const bannerY = boardY + boardSize - bannerH - Math.round(sqSize * 0.34) + Math.round((1 - alpha) * 18);

    ctx.save();
    ctx.globalAlpha = alpha;
    drawRoundedRect(ctx, bannerX, bannerY, bannerW, bannerH, 16);
    ctx.fillStyle = 'rgba(9, 13, 12, 0.9)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = palette.accent;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.accent;
    ctx.font = `800 ${Math.round(bannerH * 0.28)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('CHECKMATE', bannerX + bannerW / 2, bannerY + bannerH * 0.34);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(bannerH * 0.32)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(`${winnerName} Wins`, bannerX + bannerW / 2, bannerY + bannerH * 0.68);
    ctx.restore();
  }

  ctx.restore(); // end board clip

  // 9. Player Bars, Hook Header, Opening Subtitle, Move Callout
  const topColor: 'w' | 'b' = flipped ? 'w' : 'b';
  const bottomColor: 'w' | 'b' = flipped ? 'b' : 'w';
  const topName = topColor === 'w' ? settings.whiteDisplayName : settings.blackDisplayName;
  const bottomName = bottomColor === 'w' ? settings.whiteDisplayName : settings.blackDisplayName;
  const topElo = topColor === 'w' ? game.metadata.whiteElo : game.metadata.blackElo;
  const bottomElo = bottomColor === 'w' ? game.metadata.whiteElo : game.metadata.blackElo;

  const activeClockSnap =
    frameState.activeMoveIndex >= 0
      ? timeline.moveClocks[frameState.activeMoveIndex]
      : timeline.initialClock;
  const topClock = topColor === 'w' ? activeClockSnap?.white : activeClockSnap?.black;
  const bottomClock = bottomColor === 'w' ? activeClockSnap?.white : activeClockSnap?.black;
  const showClocks =
    settings.showClocks && (game.metadata.hasClocks || settings.clockPreset !== 'pgn');

  const topCaptured =
    topColor === 'w' ? currentMaterial.capturedByWhite : currentMaterial.capturedByBlack;
  const bottomCaptured =
    bottomColor === 'w' ? currentMaterial.capturedByWhite : currentMaterial.capturedByBlack;
  const topAdv =
    topColor === 'w'
      ? Math.max(0, currentMaterial.advantageWhite)
      : Math.max(0, -currentMaterial.advantageWhite);
  const bottomAdv =
    bottomColor === 'w'
      ? Math.max(0, currentMaterial.advantageWhite)
      : Math.max(0, -currentMaterial.advantageWhite);

  const nextTurnColor: 'w' | 'b' = activeMove
    ? activeMove.color === 'w'
      ? 'b'
      : 'w'
    : 'w';

  if (isVertical) {
    // Hook title & Opening name above top player bar
    const hook = settings.hookText.trim();
    const openingLabel =
      settings.showOpening && game.metadata.opening
        ? `${game.metadata.eco ? `${game.metadata.eco} · ` : ''}${game.metadata.opening}`
        : '';

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (hook) {
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 50px "Plus Jakarta Sans", system-ui, sans-serif';
      const lines = wrapTextLines(ctx, hook, width - 64, 2);
      const startY = lines.length > 1 ? boardY - 254 : boardY - 224;
      lines.forEach((line, idx) => {
        ctx.fillText(line, width / 2, startY + idx * 58);
      });
    }

    if (openingLabel) {
      ctx.fillStyle = palette.accent;
      ctx.font = '600 28px "DM Sans", system-ui, sans-serif';
      ctx.fillText(openingLabel, width / 2, boardY - 140);
    } else if (game.metadata.event && !hook) {
      ctx.fillStyle = palette.textSecondary;
      ctx.font = '600 28px "DM Sans", system-ui, sans-serif';
      ctx.fillText(game.metadata.event, width / 2, boardY - 140);
    }
    ctx.restore();

    const barX = evalBarX;
    const barW = totalUnitW;
    const barH = 92;

    drawPlayerBar(
      ctx,
      barX,
      boardY - barH - 14,
      barW,
      barH,
      topName,
      topElo,
      topColor,
      nextTurnColor === topColor,
      topClock,
      showClocks,
      topCaptured,
      topAdv,
      settings.showCapturedMaterial,
      palette,
    );

    drawPlayerBar(
      ctx,
      barX,
      boardY + boardSize + 14,
      barW,
      barH,
      bottomName,
      bottomElo,
      bottomColor,
      nextTurnColor === bottomColor,
      bottomClock,
      showClocks,
      bottomCaptured,
      bottomAdv,
      settings.showCapturedMaterial,
      palette,
    );

    // Move Callout & Optional Comment
    const calloutY = boardY + boardSize + barH + 46;
    if (activeMove) {
      const moveLabel = `${activeMove.moveNumber}${activeMove.color === 'w' ? '.' : '...'} ${activeMove.san}${activeMove.badge ? ` ${activeMove.badge}` : ''}`;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = palette.textPrimary;
      ctx.font = '700 52px "JetBrains Mono", monospace';
      ctx.fillText(moveLabel, width / 2, calloutY + 24);

      if (activeMove.comment) {
        ctx.fillStyle = palette.textSecondary;
        ctx.font = '500 28px "DM Sans", system-ui, sans-serif';
        const lines = wrapTextLines(ctx, activeMove.comment, width - 140, 2);
        lines.forEach((line, idx) => {
          ctx.fillText(line, width / 2, calloutY + 86 + idx * 36);
        });
      } else {
        const tag = activeMove.isCheckmate
          ? 'CHECKMATE'
          : activeMove.isCheck
            ? 'CHECK'
            : activeMove.isCapture
              ? 'CAPTURE'
              : activeMove.isCastle
                ? 'CASTLE'
                : null;
        if (tag) {
          ctx.fillStyle = activeMove.isCheckmate || activeMove.isCheck ? '#F87171' : palette.accent;
          ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(tag, width / 2, calloutY + 82);
        }
      }
      ctx.restore();
    } else {
      ctx.fillStyle = palette.textSecondary;
      ctx.font = '600 32px "DM Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Starting Position', width / 2, calloutY + 34);
    }
  } else {
    // 16:9 Landscape layout (1920x1080)
    const sideX = boardX + boardSize + 56;
    const sideW = width - sideX - 68;

    drawPlayerBar(
      ctx,
      sideX,
      boardY,
      sideW,
      100,
      topName,
      topElo,
      topColor,
      nextTurnColor === topColor,
      topClock,
      showClocks,
      topCaptured,
      topAdv,
      settings.showCapturedMaterial,
      palette,
    );

    drawPlayerBar(
      ctx,
      sideX,
      boardY + boardSize - 100,
      sideW,
      100,
      bottomName,
      bottomElo,
      bottomColor,
      nextTurnColor === bottomColor,
      bottomClock,
      showClocks,
      bottomCaptured,
      bottomAdv,
      settings.showCapturedMaterial,
      palette,
    );

    const midY = boardY + boardSize / 2;
    ctx.save();
    drawRoundedRect(ctx, sideX, midY - 235, sideW, 470, 22);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = palette.cardBorder;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const topMeta =
      settings.hookText.trim() ||
      (settings.showOpening && game.metadata.opening ? game.metadata.opening : '');
    if (topMeta) {
      ctx.fillStyle = palette.accent;
      ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
      const hookLines = wrapTextLines(ctx, topMeta, sideW - 56, 2);
      hookLines.forEach((line, i) => {
        ctx.fillText(line, sideX + sideW / 2, midY - 165 + i * 32);
      });
    }

    if (activeMove) {
      ctx.fillStyle = palette.textSecondary;
      ctx.font = '600 26px "DM Sans", sans-serif';
      ctx.fillText(
        `Move ${activeMove.moveNumber} · ${activeMove.color === 'w' ? 'White' : 'Black'}`,
        sideX + sideW / 2,
        midY - 62,
      );

      ctx.fillStyle = palette.textPrimary;
      ctx.font = '700 80px "JetBrains Mono", monospace';
      ctx.fillText(
        `${activeMove.san}${activeMove.badge ? ` ${activeMove.badge}` : ''}`,
        sideX + sideW / 2,
        midY + 18,
      );

      if (activeMove.comment) {
        ctx.fillStyle = palette.textSecondary;
        ctx.font = '500 24px "DM Sans", sans-serif';
        const lines = wrapTextLines(ctx, activeMove.comment, sideW - 60, 2);
        lines.forEach((l, i) => ctx.fillText(l, sideX + sideW / 2, midY + 110 + i * 32));
      } else {
        const badge = activeMove.isCheckmate
          ? 'CHECKMATE'
          : activeMove.isCheck
            ? 'CHECK'
            : activeMove.excitingReason?.toUpperCase() ?? '';
        if (badge) {
          ctx.fillStyle = activeMove.isCheckmate || activeMove.isCheck ? '#F87171' : palette.accent;
          ctx.font = '700 28px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(badge, sideX + sideW / 2, midY + 114);
        }
      }
    } else {
      ctx.fillStyle = palette.textSecondary;
      ctx.font = '600 34px "DM Sans", sans-serif';
      ctx.fillText('Starting Position', sideX + sideW / 2, midY + 10);
    }
    ctx.restore();
  }

  // Watermark + Optional Channel Logo Avatar
  const wmText = settings.watermarkText.trim();
  if (wmText || logoImage) {
    ctx.save();
    ctx.globalAlpha = 0.88;
    const logoSize = 44;
    ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
    const textW = wmText ? ctx.measureText(wmText).width : 0;
    const gap = wmText && logoImage ? 12 : 0;
    const totalW = (logoImage ? logoSize : 0) + gap + textW;
    const baselineY = height - 42;
    const startX = isVertical
      ? Math.round((width - totalW) / 2)
      : width - 68 - totalW;

    if (logoImage) {
      const lx = startX;
      const ly = baselineY - logoSize + 4;
      ctx.save();
      ctx.beginPath();
      ctx.arc(lx + logoSize / 2, ly + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(logoImage, lx, ly, logoSize, logoSize);
      ctx.restore();

      ctx.beginPath();
      ctx.arc(lx + logoSize / 2, ly + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = palette.cardBorder;
      ctx.stroke();
    }

    if (wmText) {
      ctx.fillStyle = palette.textSecondary;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(wmText, startX + (logoImage ? logoSize + gap : 0), baselineY);
    }
    ctx.restore();
  }

  // Bottom progress bar
  ctx.fillStyle = palette.progressTrack;
  ctx.fillRect(0, height - 12, width, 12);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(0, height - 12, Math.round(width * frameState.progressRatio), 12);

  // Intro Card Overlay
  if (frameState.phase === 'intro') {
    const fadeOut =
      frameState.introProgress > 0.82
        ? 1 - (frameState.introProgress - 0.82) / 0.18
        : 1;
    ctx.save();
    ctx.fillStyle = `rgba(9, 13, 12, ${0.92 * fadeOut})`;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = fadeOut;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (settings.hookText.trim()) {
      ctx.fillStyle = palette.accent;
      ctx.font = `800 ${isVertical ? 46 : 50}px "Plus Jakarta Sans", sans-serif`;
      const hookLines = wrapTextLines(ctx, settings.hookText.trim(), width - 160, 2);
      hookLines.forEach((l, i) => ctx.fillText(l, width / 2, height * 0.28 + i * 58));
    } else if (game.metadata.event) {
      ctx.fillStyle = palette.accent;
      ctx.font = `700 ${isVertical ? 32 : 34}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(game.metadata.event, width / 2, height * 0.32);
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${isVertical ? 64 : 74}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(settings.whiteDisplayName || 'White', width / 2, height * 0.44);

    ctx.fillStyle = palette.textSecondary;
    ctx.font = `600 ${isVertical ? 34 : 38}px "DM Sans", sans-serif`;
    ctx.fillText('vs', width / 2, height * 0.505);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${isVertical ? 64 : 74}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(settings.blackDisplayName || 'Black', width / 2, height * 0.57);

    const metaParts = [
      settings.showOpening && game.metadata.opening ? game.metadata.opening : '',
      settings.dateDisplay,
      `${timeline.activeMoves.length} moves`,
    ].filter(Boolean);
    if (metaParts.length > 0) {
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 ${isVertical ? 26 : 28}px "JetBrains Mono", monospace`;
      ctx.fillText(metaParts.join(' · '), width / 2, height * 0.67);
    }
    ctx.restore();
  }

  // Outro Card Overlay
  if (frameState.phase === 'outro') {
    const fadeIn = Math.min(1, frameState.outroProgress / 0.2);
    ctx.save();
    ctx.fillStyle = `rgba(9, 13, 12, ${0.88 * fadeIn})`;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = fadeIn;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = palette.accent;
    ctx.font = `800 ${isVertical ? 112 : 124}px "JetBrains Mono", monospace`;
    ctx.fillText(settings.resultDisplay || game.metadata.result || '*', width / 2, height * 0.41);

    const winnerLine =
      settings.resultDisplay === '1-0'
        ? `${settings.whiteDisplayName || 'White'} Wins`
        : settings.resultDisplay === '0-1'
          ? `${settings.blackDisplayName || 'Black'} Wins`
          : settings.resultDisplay === '1/2-1/2'
            ? 'Draw'
            : 'Game Complete';

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${isVertical ? 54 : 60}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(winnerLine, width / 2, height * 0.52);

    const subLine = [
      `${timeline.activeMoves.length} moves`,
      settings.dateDisplay,
      settings.watermarkText.trim(),
    ]
      .filter(Boolean)
      .join(' · ');

    if (subLine) {
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 ${isVertical ? 28 : 30}px "DM Sans", sans-serif`;
      ctx.fillText(subLine, width / 2, height * 0.61);
    }
    ctx.restore();
  }

  ctx.restore();
}
