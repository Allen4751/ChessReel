import type { PieceKey, PieceSetId } from '../chess/types';

/**
 * Open-source "cburnett" chess piece SVGs (viewBox 0 0 45 45),
 * originally created by Colin M.L. Burnett for Wikipedia/Lichess (GPLv2+ / CC-BY-SA).
 */
const CBURNETT_SVGS: Record<PieceKey, string> = {
  wP: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#fff" stroke="#111" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  bP: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#18181b" stroke="#111" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  wR: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="#fff" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" stroke-linecap="butt"/><path d="M34 14l-3 3H14l-3-3"/><path d="M31 17v12.5H14V17" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/><path d="M11 14h23" fill="none" stroke-linejoin="miter"/></g></svg>`,
  bR: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="#18181b" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zM12.5 32l1.5-2.5h17l1.5 2.5h-20zM12 36v-4h21v4H12z" stroke-linecap="butt"/><path d="M14 29.5v-13h17v13H14z" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M14 16.5L11 14h23l-3 2.5H14zM11 14V9h4v2h5V9h5v2h5V9h4v5H11z" stroke-linecap="butt"/><path d="M12 35.5h21M13 31.5h19M14 29.5h17M14 16.5h17M11 14h23" fill="none" stroke="#ececec" stroke-width="1" stroke-linejoin="miter"/></g></svg>`,
  wN: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill="#fff"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" fill="#fff"/><path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0zM14.933 15.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5z" fill="#111"/></g></svg>`,
  bN: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill="#18181b"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" fill="#18181b"/><path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0zM14.933 15.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5z" fill="#ececec" stroke="#ececec"/><path d="M24.55 10.4l-.45 1.45.5.15c3.15 1 5.65 2.49 7.9 6.75S35.75 29.06 35.25 39l-.05.5h2.25l.05-.5c.5-10.06-.88-16.85-3.25-21.34-2.37-4.49-5.79-6.64-9.19-7.16l-.51-.1z" fill="#ececec" stroke="none"/></g></svg>`,
  wB: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g fill="#fff" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke-linejoin="miter"/></g></svg>`,
  bB: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g fill="#18181b" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke="#ececec" stroke-linejoin="miter"/></g></svg>`,
  wQ: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="#fff" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM24.5 7.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM33 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0z"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-14V25L7 14l2 12z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" stroke-linecap="butt"/><path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" fill="none"/></g></svg>`,
  bQ: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="#18181b" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g fill="#18181b" stroke="none"><circle cx="6" cy="12" r="2.75"/><circle cx="14" cy="9" r="2.75"/><circle cx="22.5" cy="8" r="2.75"/><circle cx="31" cy="9" r="2.75"/><circle cx="39" cy="12" r="2.75"/></g><path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" stroke-linecap="butt"/><path d="M11 38.5a35 35 1 0 0 23 0" fill="none" stroke-linecap="butt"/><path d="M11 29a35 35 1 0 1 23 0M12.5 31.5h20M11.5 34.5a35 35 1 0 0 22 0M10.5 37.5a35 35 1 0 0 24 0" fill="none" stroke="#ececec"/></g></svg>`,
  wK: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#fff" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" fill="#fff"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0"/></g></svg>`,
  bK: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#18181b" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" fill="#18181b"/><path d="M20 8h5" stroke-linejoin="miter"/><path d="M32 29.5s8.5-4 6.03-9.65C34.15 14 25 18 22.5 24.5l.01 2.1-.01-2.1C20 18 9.906 14 6.997 19.85c-2.497 5.65 4.853 9 4.853 9" stroke="#ececec"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0" stroke="#ececec"/></g></svg>`,
};

/**
 * Generates clean, bold "Neo"-style flat-modern chess SVGs (Chess.com Neo aesthetic).
 */
function buildNeoSvgs(): Record<PieceKey, string> {
  const wFill = '#F9F7F2';
  const wStroke = '#312E2B';
  const wShade = '#DFDBD2';
  const bFill = '#363431';
  const bStroke = '#1A1917';
  const bHighlight = '#524F4A';

  const makePawn = (fill: string, stroke: string, accent: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><circle cx="22.5" cy="13.5" r="5" fill="${fill}"/><path d="M17.5 19.5h10c-.6 3.2 2.4 6.2 4.5 9.5H13c2.1-3.3 5.1-6.3 4.5-9.5z" fill="${fill}"/><rect x="11" y="34" width="23" height="5" rx="2.2" fill="${fill}"/><path d="M13 29h19l1.5 5h-22z" fill="${accent}"/></g></svg>`;

  const makeRook = (fill: string, stroke: string, accent: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round"><path d="M11 9h4v3h5V9h5v3h5V9h4v7l-3 2.5H14L11 16z" fill="${fill}"/><rect x="14" y="18.5" width="17" height="11.5" fill="${fill}"/><path d="M12.5 30h20l1.5 4.5h-23z" fill="${accent}"/><rect x="10" y="34.5" width="25" height="4.5" rx="2" fill="${fill}"/></g></svg>`;

  const makeKnight = (fill: string, stroke: string, detail: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="M13 34c1-8 6-10 9-15-3 1-7 3.5-9.5 2.5-2-.8-2-3.5-.5-5.5 2-2.5 5-5.5 7-8 .5-1.5 1-2.5 2-2.5 1.5 0 2 2 2 2 7 0 13 6 13 17 0 4-1 7-1 9.5z" fill="${fill}"/><circle cx="17.5" cy="14.5" r="1.3" fill="${detail}" stroke="none"/><rect x="10.5" y="34" width="24" height="5" rx="2.2" fill="${fill}"/></g></svg>`;

  const makeBishop = (fill: string, stroke: string, detail: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><circle cx="22.5" cy="7.5" r="2.3" fill="${fill}"/><path d="M22.5 10c-6.5 4.5-8.5 12-5 18h10c3.5-6 1.5-13.5-5-18z" fill="${fill}"/><path d="M19.5 16.5l6 6M25.5 16.5l-6 6" stroke="${detail}" stroke-width="1.8"/><path d="M15 28h15l2 6H13z" fill="${detail}"/><rect x="10.5" y="34" width="24" height="5" rx="2.2" fill="${fill}"/></g></svg>`;

  const makeQueen = (fill: string, stroke: string, accent: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round"><circle cx="7.5" cy="12" r="2.2" fill="${fill}"/><circle cx="14.5" cy="9" r="2.2" fill="${fill}"/><circle cx="22.5" cy="7.5" r="2.2" fill="${fill}"/><circle cx="30.5" cy="9" r="2.2" fill="${fill}"/><circle cx="37.5" cy="12" r="2.2" fill="${fill}"/><path d="M8.5 14l5.5 11 1.5-13.5 7 13.5 7-13.5 1.5 13.5 5.5-11-3 15.5H11.5z" fill="${fill}"/><path d="M11.5 29.5h22l1 4.5h-24z" fill="${accent}"/><rect x="10" y="34" width="25" height="5" rx="2.2" fill="${fill}"/></g></svg>`;

  const makeKing = (fill: string, stroke: string, accent: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="M22.5 6v6M19.5 9h6" stroke-width="2"/><path d="M22.5 12.5c-2.5 0-4 2.2-3 5-5.5-2-11.5 1.5-10.5 7.5.6 3.5 3.5 5.5 5 6.5h17c1.5-1 4.4-3 5-6.5 1-6-5-9.5-10.5-7.5 1-2.8-.5-5-3-5z" fill="${fill}"/><path d="M13.5 31.5h18l1 3h-20z" fill="${accent}"/><rect x="10" y="34.5" width="25" height="4.5" rx="2.1" fill="${fill}"/></g></svg>`;

  return {
    wP: makePawn(wFill, wStroke, wShade),
    bP: makePawn(bFill, bStroke, bHighlight),
    wR: makeRook(wFill, wStroke, wShade),
    bR: makeRook(bFill, bStroke, bHighlight),
    wN: makeKnight(wFill, wStroke, wStroke),
    bN: makeKnight(bFill, bStroke, '#E5E7EB'),
    wB: makeBishop(wFill, wStroke, wShade),
    bB: makeBishop(bFill, bStroke, bHighlight),
    wQ: makeQueen(wFill, wStroke, wShade),
    bQ: makeQueen(bFill, bStroke, bHighlight),
    wK: makeKing(wFill, wStroke, wShade),
    bK: makeKing(bFill, bStroke, bHighlight),
  };
}

/**
 * Generates "Alpha" & "Merida" variants by styling clean tournament vector silhouettes.
 */
function buildStyledVariantSvgs(variant: 'alpha' | 'merida'): Record<PieceKey, string> {
  const isMerida = variant === 'merida';
  const wFill = isMerida ? '#FFFDF7' : '#FFFFFF';
  const wStroke = isMerida ? '#2B2118' : '#111827';
  const bFill = isMerida ? '#2D241E' : '#0F172A';
  const bStroke = isMerida ? '#1A130F' : '#020617';
  const bTrim = isMerida ? '#E5D3B3' : '#CBD5E1';

  const result = {} as Record<PieceKey, string>;
  (Object.keys(CBURNETT_SVGS) as PieceKey[]).forEach((key) => {
    let svg = CBURNETT_SVGS[key];
    if (key.startsWith('w')) {
      svg = svg
        .replace(/#fff/gi, wFill)
        .replace(/#111/gi, wStroke)
        .replace(/stroke-width="1\.5"/g, isMerida ? 'stroke-width="1.8"' : 'stroke-width="1.25"');
    } else {
      svg = svg
        .replace(/#18181b/gi, bFill)
        .replace(/#111/gi, bStroke)
        .replace(/#ececec/gi, bTrim)
        .replace(/stroke-width="1\.5"/g, isMerida ? 'stroke-width="1.8"' : 'stroke-width="1.25"');
    }
    result[key] = svg;
  });
  return result;
}

const PIECE_SET_MAPS: Record<PieceSetId, Record<PieceKey, string>> = {
  cburnett: CBURNETT_SVGS,
  neo: buildNeoSvgs(),
  alpha: buildStyledVariantSvgs('alpha'),
  merida: buildStyledVariantSvgs('merida'),
};

export type PieceImageMap = Record<PieceKey, HTMLImageElement>;

const cachedPromises = new Map<PieceSetId, Promise<PieceImageMap>>();

function loadSvgImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = encoded;
  });
}

/**
 * Loads and caches all 12 SVG pieces for the requested piece set ('cburnett', 'neo', 'alpha', 'merida').
 */
export function loadPieceImages(pieceSet: PieceSetId = 'cburnett'): Promise<PieceImageMap> {
  const existing = cachedPromises.get(pieceSet);
  if (existing) return existing;

  const svgs = PIECE_SET_MAPS[pieceSet] ?? CBURNETT_SVGS;
  const keys = Object.keys(svgs) as PieceKey[];
  const promise = Promise.all(
    keys.map(async (key) => [key, await loadSvgImage(svgs[key])] as const),
  ).then((entries) => {
    const map = {} as PieceImageMap;
    for (const [k, img] of entries) {
      map[k] = img;
    }
    return map;
  });

  cachedPromises.set(pieceSet, promise);
  return promise;
}

/** Data-URI for one piece of a set, for use in native <img>/<image> elements (e.g. the Game Review board). */
export function getPieceDataUri(pieceSet: PieceSetId, key: PieceKey): string {
  const svgs = PIECE_SET_MAPS[pieceSet] ?? CBURNETT_SVGS;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgs[key] ?? CBURNETT_SVGS[key])}`;
}
